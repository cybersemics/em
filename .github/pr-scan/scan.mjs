#!/usr/bin/env node
// Scans what a pull request adds for secret-exfiltration and dropper code, without running any of it.
// Usage: node scan.mjs <checkout-of-pr-head> <base-sha>
//   <checkout-of-pr-head> needs enough history to find the merge base with <base-sha>.
// Exit 0: nothing found. Exit 1: findings (printed, and annotated on GitHub). Exit 2: the scan itself failed.
// Requires semgrep on PATH. See docs/testing.md § Pull request diff scan.
import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const [prDir, base] = process.argv.slice(2)
if (!prDir || !base) {
  console.error('Usage: node scan.mjs <checkout-of-pr-head> <base-sha>')
  process.exit(2)
}
const rules = join(dirname(fileURLToPath(import.meta.url)), 'rules.yml')
const cwd = resolve(prDir)

/** Paths whose change alone needs a human: they run code without being called, or steer the scanner itself. */
const SENSITIVE_PATHS =
  /(^|\/)\.semgrepignore$|(^|\/)\.npmrc$|(^|\/)\.yarnrc\.yml$|^\.yarn\/(releases|plugins|patches)\/|^\.hooks\/|^\.husky\/|^\.github\/pr-scan\//

/** Files Node or Vite runs that semgrep does not parse as JavaScript, so the code-aware rules never see them. */
const UNPARSED_SCRIPT = /\.(mts|cts)$/

/** The package.json fields whose entries yarn installs, and so whose install scripts run. */
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'resolutions']

/** A dependency specifier that fetches code from somewhere other than the npm registry. */
const NON_REGISTRY_SPECIFIER =
  /^(git|git\+\w+|github|gitlab|bitbucket|https?|file|link|portal|patch|exec):|^[\w.-]+\/[\w.-]+(#.*)?$/

/** One problem found in the pull request. */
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

// Any failure from here on is a failed scan (exit 2), never a pass and never mistaken for findings.
try {
  const mergeBase = git('merge-base', base, 'HEAD').trim()

  // -z keeps unusual paths unquoted, so the path checks below see them as they are.
  const changed = git('diff', '--name-only', '-z', '--no-renames', `${mergeBase}..HEAD`).split('\0').filter(Boolean)
  const present = new Set(
    git('diff', '--name-only', '-z', '--no-renames', '--diff-filter=d', `${mergeBase}..HEAD`)
      .split('\0')
      .filter(Boolean),
  )

  for (const path of changed.filter(path => SENSITIVE_PATHS.test(path))) {
    findings.push({
      path,
      line: 1,
      rule: 'sensitive-path',
      message: 'Changes a file that runs code implicitly or affects this scan.',
    })
  }

  for (const path of [...present]) {
    const extensionless = !/\.[^/]+$/.test(path)
    const unparsed = UNPARSED_SCRIPT.test(path) || (extensionless && /^#!.*\bnode\b/.test(show('HEAD', path) ?? ''))
    if (unparsed) {
      findings.push({
        path,
        line: 1,
        rule: 'unscanned-script',
        message: 'Adds or changes a script semgrep cannot read as JavaScript (.mts, .cts, or a node shebang).',
      })
    }
  }

  // A dependency's install scripts run with the job's secrets, and its code is not in the diff to scan. So a new
  // dependency, or one fetched from outside the npm registry, waits for a maintainer. A version bump does not.
  for (const path of [...present].filter(path => /(^|\/)package\.json$/.test(path))) {
    const before = parseJson(show(mergeBase, path)) ?? {}
    const after = parseJson(show('HEAD', path))
    if (!after) {
      findings.push({ path, line: 1, rule: 'new-dependency', message: 'package.json is not valid JSON.' })
      continue
    }
    for (const field of DEPENDENCY_FIELDS) {
      for (const [name, specifier] of Object.entries(after[field] ?? {})) {
        const old = before[field]?.[name]
        if (old === specifier) continue
        const reason =
          old === undefined
            ? `adds ${field} entry ${name}`
            : NON_REGISTRY_SPECIFIER.test(String(specifier))
              ? `points ${name} at ${specifier}, outside the npm registry`
              : null
        if (reason) {
          findings.push({
            path,
            line: 1,
            rule: 'new-dependency',
            message: `Dependency change ${reason}; its install scripts would run with secrets.`,
          })
        }
      }
    }
  }

  // yarn.lock decides what yarn actually downloads. An entry that is new or changed must come from the npm registry
  // under the name it was asked for (or be a workspace, or yarn's built-in patch of a registry package).
  for (const path of [...present].filter(path => /(^|\/)yarn\.lock$/.test(path))) {
    const before = lockEntries(show(mergeBase, path))
    for (const [key, resolution] of lockEntries(show('HEAD', path))) {
      if (before.get(key) === resolution) continue
      const names = key
        .split(/,\s*/)
        .flatMap(descriptor => [packageName(descriptor), descriptor.match(/@npm:((@[^/@]+\/)?[^@]+)@/)?.[1]])
      const name = packageName(resolution)
      const protocol = resolution.slice(name.length + 1).match(/^[\w-]+:/)?.[0]
      const fromRegistry =
        protocol === 'workspace:' ||
        (protocol === 'npm:' && names.includes(name)) ||
        (protocol === 'patch:' && /^patch:[^#]*@npm%3A[^#]*#optional!builtin</.test(resolution.slice(name.length + 1)))
      if (!fromRegistry) {
        findings.push({
          path,
          line: 1,
          rule: 'lockfile-source',
          message: `Lock entry ${key} resolves to ${resolution}, not the npm registry package it names.`,
        })
      }
    }
  }

  // An empty root .semgrepignore replaces both the pull request's own and semgrep's built-in default, which skips
  // test/, dist/ and *.min.js — places a payload could otherwise hide. A tracked one is already a finding above.
  const ignoreFile = join(cwd, '.semgrepignore')
  const ownIgnoreFile = !existsSync(ignoreFile)
  if (ownIgnoreFile) writeFileSync(ignoreFile, '')

  const semgrep = spawnSync(
    'semgrep',
    [
      'scan',
      '--config',
      rules,
      '--metrics=off',
      // A `nosemgrep` comment in the pull request must not silence a finding.
      '--disable-nosem',
      // Scan files of any size; the default skips anything over 1 MB.
      '--max-target-bytes=0',
      // Report only what is new relative to the merge base with base.
      '--baseline-commit',
      base,
      '--json',
      '--quiet',
    ],
    { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  )
  if (ownIgnoreFile) rmSync(ignoreFile)

  // Fail closed: anything short of a clean semgrep run is a failed scan, never a pass.
  if (semgrep.status !== 0) {
    console.error(semgrep.stderr || semgrep.error?.message)
    throw new Error(`semgrep exited ${semgrep.status}`)
  }
  const report = JSON.parse(semgrep.stdout)
  for (const result of report.results) {
    findings.push({
      path: result.path,
      line: result.start.line,
      rule: result.check_id.replace(/^.*\./, ''),
      message: result.extra.message,
    })
  }
  // semgrep exits 0 even when it gives up on a file: a syntax error or a rule timeout leaves that file unscanned by
  // some rules. A payload can be padded or malformed on purpose to get there, so an unscanned file is a finding.
  for (const error of report.errors) {
    const path = error.path ?? error.spans?.[0]?.file
    const summary = (error.message ?? error.type ?? '').toString().split('\n')[0]
    if (path) {
      findings.push({
        path,
        line: error.spans?.[0]?.start?.line ?? 1,
        rule: 'scan-incomplete',
        message: `semgrep could not fully scan this file: ${summary}`,
      })
    } else {
      console.info(`::notice::semgrep: ${summary}`)
    }
  }

  const github = !!process.env.GITHUB_ACTIONS
  for (const { path, line, rule, message } of findings) {
    console.info(
      github
        ? `::error file=${path},line=${line},title=PR scan: ${rule}::${message}`
        : `${path}:${line} ${rule}: ${message}`,
    )
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    const rows = findings.map(({ path, line, rule, message }) => `| \`${path}:${line}\` | ${rule} | ${message} |`)
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      findings.length
        ? `### PR scan: ${findings.length} finding(s)\n\nA maintainer must review this pull request before its code runs with secrets.\n\n| Where | Rule | Why |\n| --- | --- | --- |\n${rows.join('\n')}\n`
        : `### PR scan: nothing found in ${changed.length} changed file(s)\n`,
    )
  }
  console.info(`${findings.length} finding(s) in ${changed.length} changed file(s)`)
} catch (error) {
  console.error(error.message)
  console.error('The scan failed, so the pull request is not let through.')
  process.exit(2)
}
process.exit(findings.length ? 1 : 0)
