import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// vitest rewrites import.meta.url to a non-file URL, so resolve from the repo root, where the test
// runner's working directory is anchored.
const indexHtml = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8')

// Full-page machine translation rewrites text nodes inside the React-managed DOM, which desyncs the
// virtual DOM and crashes the app on the next commit with "Failed to execute 'removeChild' on
// 'Node': The node to be removed is not a child of this node." Chromium-based translators (Chrome,
// Edge) honor both opt-outs below, so they must not be removed.
describe('index.html', () => {
  it('opts out of machine translation on the html element', () => {
    expect(indexHtml).toMatch(/<html\s[^>]*translate="no"/)
  })

  it('includes the notranslate meta for translators that only honor the meta tag', () => {
    expect(indexHtml).toContain('<meta name="google" content="notranslate"')
  })
})
