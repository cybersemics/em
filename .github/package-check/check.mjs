#!/usr/bin/env node
// Finds the packages a pull request adds, without running any of its code. A package's install scripts run with the
// secrets of the workflow that installs it, and its code is not in the diff for a maintainer to read, so Fork Approval
// holds any pull request that brings in a new package. A version bump of a package em already uses passes.
// Usage: node check.mjs <checkout-of-pr-head> <base-sha>
//   <checkout-of-pr-head> needs enough history to find the merge base with <base-sha>.
// Exit 0: no new package. Exit 1: new packages (printed, and annotated on GitHub). Exit 2: the check itself failed.
// See docs/testing.md § New packages.
import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { resolve } from 'node:path'

const [prDir, base] = process.argv.slice(2)
if (!prDir || !base) {
  console.error('Usage: node check.mjs <checkout-of-pr-head> <base-sha>')
  process.exit(2)
}
const cwd = resolve(prDir)

/** The package.json fields whose entries yarn installs, and so whose install scripts run. */
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'resolutions']

/** A dependency specifier that fetches code from somewhere other than the npm registry. */
const NON_REGISTRY_SPECIFIER =
  /^(git|git\+\w+|github|gitlab|bitbucket|https?|file|link|portal|patch|exec):|^[\w.-]+\/[\w.-]+(#.*)?$/

/** One new package found in the pull request. */
const findings = []

/** Runs git in the checkout and returns its output. */
const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })

/** Reads a file at a commit, or returns null when it does not exist there. */
const show = (commit, path) => {
  try {
    return git('show', `${commit}:${path}`)
  } catch {
    return null
  }
}

/** Parses JSON, or returns null when it is not valid. */
const parseJson = text => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** Maps each yarn.lock entry's descriptor list to its resolution. */
const lockEntries = text =>
  new Map(
    [...(text ?? '').matchAll(/^"?([^\s#][^\n]*?)"?:\n(?:[ \t]+[^\n]*\n)*?[ \t]+resolution: "([^"]+)"/gm)].map(
      ([, key, resolution]) => [key, resolution],
    ),
  )

/** The package name a yarn descriptor or locator starts with, e.g. @scope/name from @scope/name@npm:^1.0.0. */
const packageName = locator => locator.match(/^(@[^/@]+\/)?[^@]+/)?.[0]

// Any failure from here on is a failed check (exit 2), never a pass and never mistaken for findings.
try {
  const mergeBase = git('merge-base', base, 'HEAD').trim()
  // Files the pull request adds or changes. -z keeps unusual paths unquoted.
  const changed = git('diff', '--name-only', '-z', '--no-renames', '--diff-filter=d', `${mergeBase}..HEAD`)
    .split('\0')
    .filter(Boolean)

  // A new package.json entry, or one that now points outside the npm registry.
  for (const path of changed.filter(path => /(^|\/)package\.json$/.test(path))) {
    const before = parseJson(show(mergeBase, path)) ?? {}
    const after = parseJson(show('HEAD', path))
    if (!after) {
      findings.push({ path, message: 'package.json is not valid JSON, so its dependencies cannot be checked.' })
      continue
    }
    for (const field of DEPENDENCY_FIELDS) {
      for (const [name, specifier] of Object.entries(after[field] ?? {})) {
        const old = before[field]?.[name]
        if (old === specifier) continue
        if (old === undefined) {
          findings.push({ path, message: `Adds ${field} entry ${name}.` })
        } else if (NON_REGISTRY_SPECIFIER.test(String(specifier))) {
          findings.push({ path, message: `Points ${name} at ${specifier}, outside the npm registry.` })
        }
      }
    }
  }

  // yarn.lock decides what yarn actually downloads. An entry that is new or changed must come from the npm registry
  // under the name it was asked for, or be a workspace, or be yarn's built-in patch of a registry package.
  for (const path of changed.filter(path => /(^|\/)yarn\.lock$/.test(path))) {
    const before = lockEntries(show(mergeBase, path))
    for (const [key, resolution] of lockEntries(show('HEAD', path))) {
      if (before.get(key) === resolution) continue
      const names = key
        .split(/,\s*/)
        .flatMap(descriptor => [packageName(descriptor), descriptor.match(/@npm:((@[^/@]+\/)?[^@]+)@/)?.[1]])
      const name = packageName(resolution)
      const source = resolution.slice(name.length + 1)
      const fromRegistry =
        source.startsWith('workspace:') ||
        (source.startsWith('npm:') && names.includes(name)) ||
        /^patch:[^#]*@npm%3A[^#]*#optional!builtin</.test(source)
      if (!fromRegistry) {
        findings.push({ path, message: `Lock entry ${key} resolves to ${resolution}, not the npm package it names.` })
      }
    }
  }

  // A patch file rewrites a package's code when yarn installs it.
  for (const path of changed.filter(path => path.startsWith('.yarn/patches/'))) {
    findings.push({ path, message: 'Changes a patch yarn applies to a package at install.' })
  }

  const github = !!process.env.GITHUB_ACTIONS
  for (const { path, message } of findings) {
    console.info(github ? `::error file=${path},title=New package::${message}` : `${path}: ${message}`)
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    const rows = findings.map(({ path, message }) => `| \`${path}\` | ${message} |`)
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      findings.length
        ? `### New packages: ${findings.length}\n\nA maintainer must check these packages before this pull request's code runs with secrets.\n\n| File | Change |\n| --- | --- |\n${rows.join('\n')}\n`
        : `### No new packages\n`,
    )
  }
  console.info(`${findings.length} new package change(s) in ${changed.length} changed file(s)`)
} catch (error) {
  console.error(error.message)
  console.error('The package check failed, so the pull request is not let through.')
  process.exit(2)
}
process.exit(findings.length ? 1 : 0)
