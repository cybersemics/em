#!/usr/bin/env node
// Checks check.mjs end to end: each case commits files onto a small base repository, as a pull request would, and
// asserts whether the check reports a new package.
// Usage: node .github/package-check/test.mjs
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const check = join(dirname(fileURLToPath(import.meta.url)), 'check.mjs')

/** The scripts and dependencies of the base package.json. */
const basePackage = {
  scripts: { build: 'vite build', postinstall: 'yarn build:styles' },
  dependencies: { react: '^18.2.0' },
  devDependencies: { vite: '^8.4.2' },
}

/** A yarn.lock with one react entry, resolved as given. */
const lockWith = resolution =>
  `__metadata:\n  version: 8\n\n"react@npm:^18.2.0":\n  version: 18.2.0\n  resolution: "${resolution}"\n  languageName: node\n  linkType: hard\n`

/** A package.json with the given changes to the base one. */
const packageWith = changes => JSON.stringify({ ...basePackage, ...changes }, null, 2)

/** Files every case starts from, standing in for em's own. */
const BASE = {
  'package.json': packageWith({}),
  'packages/ai/package.json': JSON.stringify({ name: 'ai', dependencies: { zod: '^3.0.0' } }, null, 2),
  'yarn.lock': lockWith('react@npm:18.2.0'),
  'src/existing.ts': 'export const x = 1\n',
}

/** Each case: the files the pull request writes, and whether the check must report a new package. */
const CASES = [
  // New packages.
  [
    'new registry dependency',
    { 'package.json': packageWith({ dependencies: { react: '^18.2.0', 'left-padx': '^1.0.0' } }) },
    true,
  ],
  [
    'new dev dependency',
    { 'package.json': packageWith({ devDependencies: { vite: '^8.4.2', 'vite-plugin-x': '^1.0.0' } }) },
    true,
  ],
  [
    'new dependency in a workspace',
    {
      'packages/ai/package.json': JSON.stringify(
        { name: 'ai', dependencies: { zod: '^3.0.0', evil: '^1.0.0' } },
        null,
        2,
      ),
    },
    true,
  ],
  ['new resolution', { 'package.json': packageWith({ resolutions: { react: '18.2.0' } }) }, true],
  [
    'dependency from GitHub',
    { 'package.json': packageWith({ dependencies: { react: 'github:attacker/react' } }) },
    true,
  ],
  [
    'dependency from a GitHub shorthand',
    { 'package.json': packageWith({ dependencies: { react: 'attacker/react' } }) },
    true,
  ],
  [
    'dependency from a tarball',
    { 'package.json': packageWith({ dependencies: { react: 'https://x.example.dev/r.tgz' } }) },
    true,
  ],
  [
    'lock entry resolved from git',
    { 'yarn.lock': lockWith('react@https://github.com/attacker/react.git#commit=abc123') },
    true,
  ],
  ['lock entry swapped for another package', { 'yarn.lock': lockWith('evil-react@npm:1.0.0') }, true],
  ['dependency patch', { '.yarn/patches/react-npm-18.2.0.patch': '+require("https")\n' }, true],
  ['package.json that is not JSON', { 'package.json': '{ "dependencies": ' }, true],
  // Ordinary changes, which must pass.
  ['source change', { 'src/existing.ts': 'export const x = 2\n' }, false],
  [
    'dependency version bump',
    { 'package.json': packageWith({ dependencies: { react: '^18.3.0' } }), 'yarn.lock': lockWith('react@npm:18.3.1') },
    false,
  ],
  ['dependency removed', { 'package.json': packageWith({ dependencies: {} }) }, false],
  ['script change', { 'package.json': packageWith({ scripts: { ...basePackage.scripts, test: 'vitest' } }) }, false],
  [
    'workspace version bump',
    { 'packages/ai/package.json': JSON.stringify({ name: 'ai', dependencies: { zod: '^3.1.0' } }, null, 2) },
    false,
  ],
]

/** Runs git in a directory and returns its output. */
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' })
/** Writes each file, creating directories as needed. */
const write = (dir, files) => {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
  }
}

let failures = 0
for (const [name, files, expected] of CASES) {
  const dir = mkdtempSync(join(tmpdir(), 'package-check-'))
  try {
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'config', 'user.email', 'test@example.com')
    git(dir, 'config', 'user.name', 'test')
    write(dir, BASE)
    git(dir, 'add', '-A')
    git(dir, 'commit', '-qm', 'base')
    const base = git(dir, 'rev-parse', 'HEAD').toString().trim()
    write(dir, files)
    git(dir, 'add', '-Af')
    git(dir, 'commit', '-qm', 'pull request')

    const { status, stdout, stderr } = spawnSync('node', [check, dir, base], {
      encoding: 'utf8',
      env: { ...process.env, GITHUB_ACTIONS: '', GITHUB_STEP_SUMMARY: '' },
    })
    const ok = status === (expected ? 1 : 0)
    if (!ok) failures++
    console.info(
      `${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` — expected exit ${expected ? 1 : 0}, got ${status}\n${stdout}${stderr}`}`,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
console.info(failures ? `${failures} of ${CASES.length} failed` : `all ${CASES.length} passed`)
process.exit(failures ? 1 : 0)
