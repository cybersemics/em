import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

// CI passes Vercel's final static output directory. A local run defaults to the web build.
const root = process.argv[2] || 'build'
const manifest = path.join(root, 'build-manifest.json')

/** Lists every emitted web asset, including workers, WASM, images, and fonts. */
const list = async directory => {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = await Promise.all(
    entries.map(entry => {
      const filename = path.join(directory, entry.name)
      return entry.isDirectory() ? list(filename) : [filename]
    }),
  )
  return files.flat()
}

// In pull_request_target, GITHUB_SHA names the base branch. HEAD is the checkout Vercel just built.
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()

const files = await Promise.all(
  (await list(root))
    .filter(filename => filename !== manifest)
    .sort()
    .map(async filename => {
      const bytes = await readFile(filename)
      return {
        path: path.relative(root, filename).split(path.sep).join('/'),
        size: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      }
    }),
)
if (!files.some(file => file.path === 'index.html')) throw new Error('Missing index.html in ' + root)
await writeFile(manifest, JSON.stringify({ commit, files, pr: Number(process.env.EM_PREVIEW_PR) || undefined }))
