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
  /(^|\/)\.semgrepignore$|(^|\/)\.npmrc$|(^|\/)\.yarnrc\.yml$|^\.yarn\/(releases|plugins)\/|^\.hooks\/|^\.husky\//

/** One problem found in the pull request. */
const findings = []

const changed = execFileSync('git', ['diff', '--name-only', '--no-renames', `${base}...HEAD`], {
  cwd,
  encoding: 'utf8',
})
  .split('\n')
  .filter(Boolean)
for (const path of changed.filter(path => SENSITIVE_PATHS.test(path))) {
  findings.push({
    path,
    line: 1,
    rule: 'sensitive-path',
    message: 'Changes a file that runs code implicitly or affects this scan.',
  })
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
let report
try {
  if (semgrep.status !== 0) throw new Error()
  report = JSON.parse(semgrep.stdout)
} catch {
  console.error(semgrep.stderr || semgrep.error?.message)
  console.error(`semgrep exited ${semgrep.status} without a readable report`)
  process.exit(2)
}
for (const result of report.results) {
  findings.push({
    path: result.path,
    line: result.start.line,
    rule: result.check_id.replace(/^.*\./, ''),
    message: result.extra.message,
  })
}
// A file semgrep cannot parse still gets the regex rules; say so rather than staying silent.
for (const error of report.errors) {
  console.info(`::notice::semgrep: ${(error.message ?? error.type ?? '').toString().split('\n')[0]}`)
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
process.exit(findings.length ? 1 : 0)
