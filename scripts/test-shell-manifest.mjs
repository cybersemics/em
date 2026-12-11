import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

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

const files = await Promise.all(
  (await list('build'))
    .filter(filename => filename !== 'build/build-manifest.json')
    .sort()
    .map(async filename => {
      const bytes = await readFile(filename)
      return {
        path: path.relative('build', filename),
        size: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      }
    }),
)
await writeFile(
  'build/build-manifest.json',
  JSON.stringify({ commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), files }),
)
