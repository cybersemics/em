import { act } from 'react'
import MimeType from '../../@types/MimeType'
import ResumeImport from '../../@types/ResumeImport'
import { EMPTY_SPACE, EM_TOKEN, HOME_PATH, HOME_TOKEN } from '../../constants'
import testFlags from '../../e2e/testFlags'
import { initialize } from '../../initialize'
import contextToPath from '../../selectors/contextToPath'
import exportContext from '../../selectors/exportContext'
import getThoughtById from '../../selectors/getThoughtById'
import store from '../../stores/app'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import getChildrenRankedByContext from '../../test-helpers/getChildrenRankedByContext'
import importDataAtFirstMatch from '../../test-helpers/importDataAtFirstMatch'
import initStore from '../../test-helpers/initStore'
import findCursor from '../../test-helpers/queries/findCursor'
import selectRange from '../../test-helpers/selectRange'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import waitForThoughtspaceIdle from '../../test-helpers/waitForThoughtspaceIdle'
import head from '../../util/head'
import removeHome from '../../util/removeHome'
import { clearActionCreator as clear } from '../clear'
import importDataActionCreator from '../importData'
import { importFilesActionCreator as importFiles } from '../importFiles'
import { importTextActionCreator as importText } from '../importText'
import { newThoughtActionCreator as newThought } from '../newThought'
import { pullActionCreator as pull } from '../pull'
import { setCursorActionCreator } from '../setCursor'
import { undoActionCreator as undo } from '../undo'

/** Helper function that initializes the store, imports html into the root, and exports it as plaintext to make easily readable assertions. This is async because importFiles is async. */
const importExport = async (html: string, outputFormat: MimeType = 'text/plain') => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })
  store.dispatch(importDataActionCreator({ html }))
  await vi.runOnlyPendingTimersAsync()
  const exported = exportContext(store.getState(), HOME_PATH, outputFormat)
  cleanup()
  return removeHome(exported)
}

beforeEach(initStore)

it('keeps a numbered list and a following bulleted list at the same level on paste', async () => {
  const actual = await importExport('<ol><li>Preheat oven</li><li>Bake bread</li></ol><ul><li>Shopping list</li></ul>')
  expect(actual).toBe(`
- Preheat oven
- Bake bread
- Shopping list
`)
})

it('nested lists without whitespace', async () => {
  const actual = await importExport(`<ul><li>a<ul><li>b<ul><li>c</li></ul></li></ul></li></ul>`)
  expect(actual).toBe(`
- a
  - b
    - c
`)
})

// Regression test for https://github.com/cybersemics/em/issues/4448 (Issue B)
// Pasting a series of thoughts that contains multiple empty thoughts routes through the multiline importFiles path,
// where each empty thought was previously merged into the first imported empty sibling and silently dropped.
// Each empty thought should be preserved as a distinct sibling.
it('preserve multiple empty thoughts within a series', async () => {
  const actual = await importExport(`<ul><li>A</li><li></li><li>B</li><li></li><li>C</li></ul>`)
  expect(actual).toBe(`
- A
- ${''}
- B
- ${''}
- C
`)
})

it('alternating nested lists', async () => {
  const actual = await importExport(`
<li>a
  <ul>
    <li>b</li>
  </ul>
</li>
<li>c
  <ul>
    <li>d</li>
  </ul>
</li>
      
`)

  expect(actual).toBe(`
- a
  - b
- c
  - d
`)
})

// TODO
it.skip('multi-line nested html tags', async () => {
  const paste = `
  <li><i><b>A</b></i></li>
  <li><i><b>B</b></i></li>
  <li><i><b>C</b></i></li>
  `
  const actual = await importExport(paste, 'text/html')

  const expectedOutput = `<ul>
  <li>${HOME_TOKEN}${'  '}
    <ul>
      <li><i><b>A</b></i></li>
      <li><i><b>B</b></i></li>
      <li><i><b>C</b></i></li>
    </ul>
  </li>
</ul>`
  expect(actual).toBe(expectedOutput)
})

// TODO
it.skip('text that contains non-closed span tag', async () => {
  const paste = `
    <li>a</li>
    <li>b</li>
    <li><span>c</li>
    <li>d</li>
  `
  const actual = await importExport(paste)
  expect(actual).toBe(
    `
- a
- b
- c
- d
`,
  )
})

// TODO
it.skip('text that contains em tag', async () => {
  const text = `
    <li>a<ul>
      <li>b</li>
      <li><em>c</em></li>
    </ul></li>
  `
  const exported = await importExport(text, 'text/html')
  expect(exported.trim()).toBe(
    `<ul>
  <li>${HOME_TOKEN}${EMPTY_SPACE}
    <ul>
      <li>a${EMPTY_SPACE}${EMPTY_SPACE}${EMPTY_SPACE}
        <ul>
          <li>b</li>
          <li><em>c</em></li>
        </ul>
      </li>
    </ul>
  </li>
</ul>`,
  )
})

// TODO
it.skip('text that contains br tag that does not have children', async () => {
  const text = `
    <li>a</li>
    <li>b</li>
    <li>c<br></li>
  `
  const exported = await importExport(text)
  expect(exported.trim()).toBe(
    `- a
- b
- c`,
  )
})

// TODO
it.skip('text that contains br tag that has note children', async () => {
  const text = `
    <li>a</li>
    <li>b</li>
    <li>c<br><span aria-label="note">This is c!</span></li>
  `
  const exported = await importExport(text)
  expect(exported.trim()).toBe(
    `- a
- b
- c
  - =note
    - This is c!`,
  )
})

// TODO
it.skip('text that contains one or more than one not allowed formattting tags', async () => {
  const text = `
    <li>a</li>
    <li>b <sup>c</sup></li>
    <li>c (<sub>d</sub>)<ul>
      <li>d <pre>123</pre></li>
    </ul></li>
  `
  const exported = await importExport(text)
  const expected = `
- a
- b c
- c (d)
  - d 123
  `
  expect(exported.trim()).toBe(expected.trim())
})

// TODO: Needs to be rewritten to avoid converting from HTML -> JSON -> text -> HTML. See commit.
it.skip('should paste plain text that contains formatting', async () => {
  const paste = `<b>a</b>
<b>b</b>`
  const actual = await importExport(paste, 'text/html')
  expect(actual).toBe(
    `<ul>
  <li>${HOME_TOKEN}${EMPTY_SPACE}
    <ul>
      <li><b>a</b></li>
      <li><b>b</b></li>
    </ul>
  </li>
</ul>`,
  )
})

// TODO: Needs to be rewritten to avoid converting from HTML -> JSON -> text -> HTML. See commit.
it.skip('should paste plain text that contains formatting and bullet indicator is inside of formatting tags', async () => {
  const paste = `<b>a</b>
<b> -b</b>`
  const actual = await importExport(paste, 'text/html')
  const expectedHTML = `<ul>
  <li>${HOME_TOKEN}${EMPTY_SPACE}
    <ul>
      <li><b>a</b>${EMPTY_SPACE}${EMPTY_SPACE}${EMPTY_SPACE}
        <ul>
          <li><b>b</b></li>
        </ul>
      </li>
    </ul>
  </li>
</ul>`
  expect(actual).toBe(expectedHTML)
})

// TODO: Needs to be rewritten to avoid converting from HTML -> JSON -> text -> HTML. See commit.
it.skip('should paste text properly that is copied from OSX Notes.app', async () => {
  /* eslint-disable no-irregular-whitespace */
  const paste = `<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN" "http://www.w3.org/TR/html4/strict.dtd">
<html>
<head>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
<meta http-equiv="Content-Style-Type" content="text/css">
<title></title>
<meta name="Generator" content="Cocoa HTML Writer">
<meta name="CocoaVersion" content="1894.6">
<style type="text/css">
p.p1 {margin: 0.0px 0.0px 0.0px 0.0px; font: 12.0px 'Helvetica Neue'}
</style>
</head>
<body>
<p class="p1">A</p>
<p class="p1"><span class="Apple-converted-space"> </span>- B</p>
<p class="p1"><span class="Apple-converted-space"> </span>- C</p>
</body>
</html>
`
  /* eslint-enable no-irregular-whitespace */

  const actual = await importExport(paste, 'text/html')
  const expectedOutput = `<ul>
  <li>${HOME_TOKEN}${EMPTY_SPACE}
    <ul>
      <li>A${EMPTY_SPACE}${EMPTY_SPACE}${EMPTY_SPACE}
        <ul>
          <li>B</li>
          <li>C</li>
        </ul>
      </li>
    </ul>
  </li>
</ul>`
  expect(actual).toBe(expectedOutput)
})

// A code editor copies its text as a <pre>, which is parsed as text, so its indented lines become an outline.
it('should paste text properly that is copied from WebStorm', async () => {
  const paste = `<html>
       <head>
          <meta http-equiv="content-type" content="text/html; charset=UTF-8">
       </head>
       <body>
          <pre style="background-color:#2b2b2b;color:#a9b7c6;font-family:'JetBrains Mono',monospace;font-size:9.8pt;">A<br>&#32;-B<br>&#32;-C<br></pre>
       </body>
    </html>`

  const actual = await importExport(paste, 'text/html')
  const expectedOutput = `<ul>
  <li>${HOME_TOKEN}${EMPTY_SPACE}
    <ul>
      <li>A${EMPTY_SPACE}${EMPTY_SPACE}${EMPTY_SPACE}
        <ul>
          <li>B</li>
          <li>C</li>
        </ul>
      </li>
    </ul>
  </li>
</ul>`
  expect(actual).toBe(expectedOutput)
})

// TODO: Needs to be rewritten to avoid converting from HTML -> JSON -> text -> HTML. See commit.
it.skip('should paste text properly that is copied from iOS notes.app', async () => {
  const paste =
    '<meta charset="UTF-8"><p class="p1" style="margin: 0px; font-style: normal; font-variant-caps: normal; font-weight: normal; font-stretch: normal; font-size: 14px; line-height: normal; caret-color: rgb(0, 0, 0); color: rgb(0, 0, 0); letter-spacing: normal; orphans: auto; text-align: start; text-indent: 0px; text-transform: none; white-space: normal; widows: auto; word-spacing: 0px; -webkit-tap-highlight-color: rgba(26, 26, 26, 0.3); -webkit-text-size-adjust: auto; -webkit-text-stroke-width: 0px; text-decoration: none;"><span class="s1" style="font-weight: normal; font-style: normal; font-size: 14px;">A</span></p><p class="p1" style="margin: 0px; font-style: normal; font-variant-caps: normal; font-weight: normal; font-stretch: normal; font-size: 14px; line-height: normal; caret-color: rgb(0, 0, 0); color: rgb(0, 0, 0); letter-spacing: normal; orphans: auto; text-align: start; text-indent: 0px; text-transform: none; white-space: normal; widows: auto; word-spacing: 0px; -webkit-tap-highlight-color: rgba(26, 26, 26, 0.3); -webkit-text-size-adjust: auto; -webkit-text-stroke-width: 0px; text-decoration: none;"><span class="s1" style="font-weight: normal; font-style: normal; font-size: 14px;"><span class="Apple-converted-space"> </span>- B</span></p><p class="p1" style="margin: 0px; font-style: normal; font-variant-caps: normal; font-weight: normal; font-stretch: normal; font-size: 14px; line-height: normal; caret-color: rgb(0, 0, 0); color: rgb(0, 0, 0); letter-spacing: normal; orphans: auto; text-align: start; text-indent: 0px; text-transform: none; white-space: normal; widows: auto; word-spacing: 0px; -webkit-tap-highlight-color: rgba(26, 26, 26, 0.3); -webkit-text-size-adjust: auto; -webkit-text-stroke-width: 0px; text-decoration: none;"><span class="s1" style="font-weight: normal; font-style: normal; font-size: 14px;"><span class="Apple-converted-space"> </span>- C</span></p>'

  const actual = await importExport(paste, 'text/html')
  const expectedOutput = `<ul>
  <li>${HOME_TOKEN}${EMPTY_SPACE}
    <ul>
      <li>A${EMPTY_SPACE}${EMPTY_SPACE}${EMPTY_SPACE}
        <ul>
          <li>B</li>
          <li>C</li>
        </ul>
      </li>
    </ul>
  </li>
</ul>`
  expect(actual).toBe(expectedOutput)
})

// TODO: Needs to be rewritten to avoid converting from HTML -> JSON -> text -> HTML. See commit.
it.skip('should paste text that contains formatting properly that is copied from OSX Notes.app', async () => {
  /* eslint-disable no-irregular-whitespace */
  const paste = `<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN" "http://www.w3.org/TR/html4/strict.dtd">
<html>
<head>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
<meta http-equiv="Content-Style-Type" content="text/css">
<title></title>
<meta name="Generator" content="Cocoa HTML Writer">
<meta name="CocoaVersion" content="1894.6">
<style type="text/css">
p.p1 {margin: 0.0px 0.0px 0.0px 0.0px; font: 12.0px 'Helvetica Neue'}
</style>
</head>
<body>
<p class="p1"><b><i>A</i></b></p>
<p class="p1"><span class="Apple-converted-space">  </span>- <b>B</b></p>
<p class="p1"><span class="Apple-converted-space">  </span>- <i>C</i></p>
</body>
</html>
`
  /* eslint-enable no-irregular-whitespace */

  const actual = await importExport(paste, 'text/html')
  const expectedOutput = `<ul>
  <li>${HOME_TOKEN}${EMPTY_SPACE}
    <ul>
      <li><b><i>A</i></b>${EMPTY_SPACE}${EMPTY_SPACE}${EMPTY_SPACE}
        <ul>
          <li><b>B</b></li>
          <li><i>C</i></li>
        </ul>
      </li>
    </ul>
  </li>
</ul>`
  expect(actual).toBe(expectedOutput)
})

// TODO: Needs to be rewritten to avoid converting from HTML -> JSON -> text -> HTML. See commit.
it.skip('should paste text that contains multiple formatting properly that is copied from OSX Notes.app', async () => {
  /* eslint-disable no-irregular-whitespace */
  const paste = `<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN" "http://www.w3.org/TR/html4/strict.dtd">
<html>
<head>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
<meta http-equiv="Content-Style-Type" content="text/css">
<title></title>
<meta name="Generator" content="Cocoa HTML Writer">
<meta name="CocoaVersion" content="1894.6">
<style type="text/css">
p.p1 {margin: 0.0px 0.0px 0.0px 0.0px; font: 12.0px 'Helvetica Neue'}
</style>
</head>
<body>
<p class="p1"><b>A</b></p>
<p class="p1"><span class="Apple-converted-space"> </span>- <b><i>B</i></b></p>
<p class="p1"><span class="Apple-converted-space"> </span>- <b>C</b></p>
</body>
</html>

`
  /* eslint-enable no-irregular-whitespace */

  const actual = await importExport(paste, 'text/html')
  const expectedOutput = `<ul>
  <li>${HOME_TOKEN}${EMPTY_SPACE}
    <ul>
      <li><b>A</b>${EMPTY_SPACE}${EMPTY_SPACE}${EMPTY_SPACE}
        <ul>
          <li><b><i>B</i></b></li>
          <li><b>C</b></li>
        </ul>
      </li>
    </ul>
  </li>
</ul>`
  expect(actual).toBe(expectedOutput)
})

// TODO: Formatting should not be stripped out
it.skip('should paste text that contains formatting that is copied from iOS notes.app', async () => {
  const paste = `<meta charset="UTF-8"><p class="p1"
                         style="margin: 0px; font-style: normal; font-variant-caps: normal; font-weight: normal; font-stretch: normal; font-size: 14px; line-height: normal; caret-color: rgb(0, 0, 0); color: rgb(0, 0, 0); letter-spacing: normal; orphans: auto; text-align: start; text-indent: 0px; text-transform: none; white-space: normal; widows: auto; word-spacing: 0px; -webkit-tap-highlight-color: rgba(26, 26, 26, 0.3); -webkit-text-size-adjust: auto; -webkit-text-stroke-width: 0px; text-decoration: none;">
    <span class="s1" style="font-weight: bold; font-style: normal; font-size: 14px;">A</span></p><p class="p1"
                                                                                                    style="margin: 0px; font-style: normal; font-variant-caps: normal; font-weight: normal; font-stretch: normal; font-size: 14px; line-height: normal; caret-color: rgb(0, 0, 0); color: rgb(0, 0, 0); letter-spacing: normal; orphans: auto; text-align: start; text-indent: 0px; text-transform: none; white-space: normal; widows: auto; word-spacing: 0px; -webkit-tap-highlight-color: rgba(26, 26, 26, 0.3); -webkit-text-size-adjust: auto; -webkit-text-stroke-width: 0px; text-decoration: none;">
    <span class="s1" style="font-weight: bold; font-style: normal; font-size: 14px;"><span class="Apple-converted-space"> </span>B</span></p>`

  const actual = await importExport(paste, 'text/html')
  const expectedOutput = `<ul>
  <li>${HOME_TOKEN}${EMPTY_SPACE}
    <ul>
      <li><span style="font-weight: bold;">A</span>${EMPTY_SPACE}${EMPTY_SPACE}${EMPTY_SPACE}
        <ul>
          <li><span style="font-weight: bold;"> B</span></li>
        </ul>
      </li>
    </ul>
  </li>
</ul>`
  expect(actual).toBe(expectedOutput)
})

it('should paste text with an improperly nested meta tag', async () => {
  const html = `
  <li>a<ul>
    <li>b<ul>
      <li>c<ul>
        <li>d</li>
      </ul></li>
      <li><li><meta><span>x</li>
        <li>e</li>
      </ul></li>
    </ul></li>
  </ul></li>
  `

  expect(await importExport(html)).toBe(`
- a
  - b
    - c
      - d
    - ${''}
    - x
      - e
`)
})

it('simple duplicate', async () => {
  const text = `
    - a
    - a
  `

  const expectedExport = `
- a
- a`
  const exported = await importExport(text)

  expect(exported.trim()).toBe(expectedExport.trim())
})

it('multiple duplicates', async () => {
  const text = `
    - a
      - b
        - c
        - c
        - d
      - b
    - a
      - b
        - d
        - e
    `

  const expectedExport = `
- a
  - b
    - c
    - c
    - d
  - b
- a
  - b
    - d
    - e`
  const exported = await importExport(text)

  expect(exported.trim()).toBe(expectedExport.trim())
})

// https://github.com/cybersemics/em/pull/4539#pullrequestreview-4919104066
it('keeps children under each duplicate ancestor', async () => {
  const actual = await importExport(`<ul><li>foo<ul><li>bar</li></ul></li><li>foo<ul><li>baz</li></ul></li></ul>`)
  expect(actual).toBe(`
- foo
  - bar
- foo
  - baz
`)
})

// https://github.com/cybersemics/em/issues/2712
// importText and importFiles are two pipelines for the same import. They are being consolidated into one, so each
// outline is imported into two identical destinations, once through each pipeline, and both must give the same outline.
describe('importText and importFiles import the same outline', () => {
  it.each([
    {
      name: 'duplicate siblings',
      destination: '',
      text: `
- a
- a`,
      expected: `
  - a
  - a`,
    },
    {
      name: 'duplicate nested thoughts',
      destination: '',
      text: `
- a
  - b
    - c
  - b
- a
  - b
    - d`,
      expected: `
  - a
    - b
      - c
    - b
  - a
    - b
      - d`,
    },
    {
      name: 'empty thoughts',
      destination: '',
      text: `
- a
- ${''}
- b`,
      expected: `
  - a
  - ${''}
  - b`,
    },
    {
      name: 'duplicates of the descendants of the destination',
      destination: `
- b
  - c`,
      text: `
- b
  - d
- e`,
      expected: `
  - b
    - c
  - b
    - d
  - e`,
    },
    {
      name: 'metaprogramming attributes',
      destination: `
- =sort
  - Alphabetical
- b`,
      text: `
- =sort
  - Alphabetical
- c
  - =pin
    - true
  - d`,
      expected: `
  - =sort
    - Alphabetical
  - b
  - c
    - =pin
      - true
    - d`,
    },
  ])('$name', async ({ destination, text, expected }) => {
    vi.useFakeTimers()
    const { cleanup } = await initialize({ storage: 'memory' })

    store.dispatch([
      importText({ text: '- text\n- files' }),
      (dispatch, getState) => dispatch(importText({ path: contextToPath(getState(), ['text'])!, text: destination })),
      (dispatch, getState) => dispatch(importText({ path: contextToPath(getState(), ['files'])!, text: destination })),
      (dispatch, getState) => dispatch(importText({ path: contextToPath(getState(), ['text'])!, text })),
      (dispatch, getState) =>
        dispatch(
          importFiles({
            path: contextToPath(getState(), ['files'])!,
            files: [{ lastModified: 0, name: 'test', size: text.length, text: async () => text }],
          }),
        ),
    ])

    await vi.runOnlyPendingTimersAsync()

    const exportedText = exportContext(store.getState(), ['text'], 'text/plain')
    const exportedFiles = exportContext(store.getState(), ['files'], 'text/plain')

    cleanup()

    expect(exportedText).toBe(`- text${expected}`)
    expect(exportedFiles).toBe(`- files${expected}`)
  })

  it('an empty destination thought with siblings', async () => {
    vi.useFakeTimers()
    const { cleanup } = await initialize({ storage: 'memory' })

    const text = `
- a
- b`

    store.dispatch([
      importText({
        text: `
          - text
            - x
            - y
          - files
            - x
            - y
        `,
      }),
      setCursor(['text', 'x']),
      newThought({}),
      setCursor(['files', 'x']),
      newThought({}),
      (dispatch, getState) => dispatch(importText({ path: contextToPath(getState(), ['text', ''])!, text })),
      (dispatch, getState) =>
        dispatch(
          importFiles({
            path: contextToPath(getState(), ['files', ''])!,
            files: [{ lastModified: 0, name: 'test', size: text.length, text: async () => text }],
          }),
        ),
    ])

    await vi.runOnlyPendingTimersAsync()

    const exportedText = exportContext(store.getState(), ['text'], 'text/plain')
    const exportedFiles = exportContext(store.getState(), ['files'], 'text/plain')

    cleanup()

    expect(exportedText).toBe(`- text
  - x
  - a
  - b
  - y`)
    expect(exportedFiles).toBe(`- files
  - x
  - a
  - b
  - y`)
  })
})

// https://github.com/cybersemics/em/issues/2712
// A resumed import continues from the number of thoughts recorded in the resume manifest. Duplicates are not merged,
// so a count that falls behind the thoughts actually imported would import them a second time. Recording the count
// after every thought keeps it from falling behind.
it('records the progress of an import after every imported thought', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })
  const setItem = vi.spyOn(localStorage, 'setItem')
  setItem.mockClear()

  const text = `
- a
  - b
- c`

  store.dispatch(
    importFiles({
      path: HOME_PATH,
      files: [{ lastModified: 0, name: 'test', size: text.length, text: async () => text }],
    }),
  )

  await vi.runOnlyPendingTimersAsync()

  // the number of thoughts imported, recorded in each write of the resume manifest
  const thoughtsImported = setItem.mock.calls
    .filter(([key]) => key === 'resume-imports')
    .map(([, value]) =>
      Object.values(JSON.parse(value) as Record<string, { thoughtsImported: number }>).map(
        file => file.thoughtsImported,
      ),
    )

  cleanup()

  // the manifest is deleted once the import is complete
  expect(thoughtsImported).toEqual([[0], [1], [2], [3], []])
})

// https://github.com/cybersemics/em/issues/6465
it.skip('does not import a thought again when an import is resumed from before it was recorded', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })
  const setItem = vi.spyOn(localStorage, 'setItem')

  const text = `
- a
  - b
  - c
  - d`

  // import a, b and c
  store.dispatch(
    importFiles({
      path: HOME_PATH,
      files: [{ lastModified: 0, name: 'test', size: 0, text: async () => '- a\n  - b\n  - c' }],
    }),
  )
  await vi.runOnlyPendingTimersAsync()

  // Resume the import from the manifest as it was recorded once b was imported, as if it had been interrupted after c
  // was saved but before it was recorded.
  const manifest = setItem.mock.calls
    .filter(([key]) => key === 'resume-imports')
    .flatMap(([, value]) => Object.values(JSON.parse(value) as Record<string, ResumeImport>))
    .find(resumeImport => resumeImport.thoughtsImported === 2)!
  store.dispatch(importFiles({ resume: [{ ...manifest, text }] }))
  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

  cleanup()

  expect(removeHome(exported)).toBe(`
- a
  - b
  - c
  - d
`)
})

// https://github.com/cybersemics/em/issues/6499
// A resumed import does not import the thoughts of a previous session again, so it needs their Paths to import their
// remaining descendants into them. Walking down by value would take the first a.
it('resumes the children of a thought into it when an earlier sibling has the same value', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })
  const setItem = vi.spyOn(localStorage, 'setItem')

  const text = `
- a
- a
  - u1
  - u2`

  // Import both a's, then resume the import from the manifest as it was recorded once the second a was imported, as if
  // it had been interrupted before u1. Reload from storage first, as a refresh does.
  store.dispatch(
    importFiles({
      path: HOME_PATH,
      files: [{ lastModified: 0, name: 'test', size: 0, text: async () => '- a\n- a' }],
    }),
  )
  await vi.runOnlyPendingTimersAsync()
  const manifest = setItem.mock.calls
    .filter(([key]) => key === 'resume-imports')
    .flatMap(([, value]) => Object.values(JSON.parse(value) as Record<string, ResumeImport>))
    .find(resumeImport => resumeImport.thoughtsImported === 2)!
  store.dispatch(clear())
  await store.dispatch(pull([HOME_TOKEN], { maxDepth: 1 }))
  store.dispatch(importFiles({ resume: [{ ...manifest, text }] }))
  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

  cleanup()

  expect(removeHome(exported)).toBe(`
- a
- a
  - u1
  - u2
`)
})

// https://github.com/cybersemics/em/issues/2712
// The cursor is set on the first imported thought that is not a metaprogramming attribute. Duplicates are not merged,
// so when it duplicates an existing sibling, the cursor belongs on the imported thought, not on the existing one.
it('sets the cursor on the imported thought when it duplicates an existing sibling', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch([
    importText({
      text: `
        - a
          - b
      `,
    }),
    importDataAtFirstMatch(['a'], {
      text: `
- =sort
  - Alphabetical
- b
- c`,
    }),
  ])

  await vi.runOnlyPendingTimersAsync()

  const state = store.getState()
  const [, bImported] = getChildrenRankedByContext(state, ['a']).filter(child => child.value === 'b')

  cleanup()

  expect(state.cursor && head(state.cursor)).toBe(bImported.id)
})

// https://github.com/cybersemics/em/issues/2712
it('does not merge a pasted thought into a duplicate sibling', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch([
    importText({
      text: `
        - a
          - b
        - x
      `,
    }),
    setCursor(['x']),
    newThought({}),
    (dispatch, getState) =>
      dispatch(
        importDataActionCreator({
          path: contextToPath(getState(), [''])!,
          text: `
- a
  - b
    - c
- y`,
        }),
      ),
  ])

  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

  cleanup()

  expect(removeHome(exported)).toBe(`
- a
  - b
- x
- a
  - b
    - c
- y
`)
})

// https://github.com/cybersemics/em/issues/2712
it('does not merge pasted children into duplicate descendants of the destination', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch([
    importText({
      text: `
        - a
          - b
            - c
      `,
    }),
    (dispatch, getState) =>
      dispatch(
        importDataActionCreator({
          path: contextToPath(getState(), ['a'])!,
          text: `
- b
  - d
- e`,
        }),
      ),
  ])

  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

  cleanup()

  expect(removeHome(exported)).toBe(`
- a
  - b
    - c
  - b
    - d
  - e
`)
})

// https://github.com/cybersemics/em/issues/2712
// Merging duplicates required the descendants of each duplicate at the destination to be loaded before every imported
// thought, which made importing slow. Since duplicates are no longer merged, a pending duplicate must be left pending.
it('does not load the pending descendants of a duplicate at the destination', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch(
    importText({
      text: `
        - a
          - b
            - c
        - x
      `,
    }),
  )
  await waitForThoughtspaceIdle()

  // reload from storage one level deep, so that a/b is pending
  store.dispatch(clear())
  await store.dispatch(pull([HOME_TOKEN], { maxDepth: 1 }))
  expect(getThoughtById(store.getState(), head(contextToPath(store.getState(), ['a', 'b'])!))?.pending).toBe(true)

  store.dispatch([
    setCursor(['x']),
    newThought({}),
    (dispatch, getState) =>
      dispatch(
        importDataActionCreator({
          path: contextToPath(getState(), [''])!,
          text: `
- a
  - b
    - d
- y`,
        }),
      ),
  ])

  await vi.runOnlyPendingTimersAsync()

  const state = store.getState()
  // c is left in storage, so it is not in the export until it is loaded
  const exported = exportContext(state, HOME_PATH, 'text/plain')
  const pending = getThoughtById(state, head(contextToPath(state, ['a', 'b'])!))?.pending

  // load everything to show that c was left untouched under the original a/b
  await store.dispatch(pull([HOME_TOKEN], { maxDepth: Infinity }))
  const exportedAfterPull = exportContext(store.getState(), HOME_PATH, 'text/plain')

  cleanup()

  expect(removeHome(exported)).toBe(`
- a
  - b
- x
- a
  - b
    - d
- y
`)
  expect(pending).toBe(true)
  expect(removeHome(exportedAfterPull)).toBe(`
- a
  - b
    - c
- x
- a
  - b
    - d
- y
`)
})

// Metaprogramming attributes are the only thoughts that are still merged on import, so importing an attribute that
// already exists in the destination must not create a second one.
describe('merge metaprogramming attributes', () => {
  it('merges a pasted attribute into an existing attribute of the destination', async () => {
    vi.useFakeTimers()
    const { cleanup } = await initialize({ storage: 'memory' })

    store.dispatch([
      importText({
        text: `
          - a
            - =sort
              - Alphabetical
            - b
        `,
      }),
      (dispatch, getState) =>
        dispatch(
          importDataActionCreator({
            path: contextToPath(getState(), ['a'])!,
            text: `
- =sort
  - Alphabetical
- c`,
          }),
        ),
    ])

    await vi.runOnlyPendingTimersAsync()

    const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

    cleanup()

    expect(removeHome(exported)).toBe(`
- a
  - =sort
    - Alphabetical
  - b
  - c
`)
  })

  it('merges a pasted attribute into an existing attribute of a destination that is not loaded yet', async () => {
    vi.useFakeTimers()
    const { cleanup } = await initialize({ storage: 'memory' })

    store.dispatch(
      importText({
        text: `
          - x
            - a
              - =sort
                - Alphabetical
              - b
        `,
      }),
    )
    await waitForThoughtspaceIdle()

    // reload from storage one level deep, so that x/a is pending
    store.dispatch(clear())
    await store.dispatch(pull([HOME_TOKEN], { maxDepth: 1 }))
    expect(getThoughtById(store.getState(), head(contextToPath(store.getState(), ['x', 'a'])!))?.pending).toBe(true)

    store.dispatch((dispatch, getState) =>
      dispatch(
        importDataActionCreator({
          path: contextToPath(getState(), ['x', 'a'])!,
          text: `
- =sort
  - Alphabetical
- c`,
        }),
      ),
    )

    await vi.runOnlyPendingTimersAsync()

    // load everything so the export shows the whole outline
    await store.dispatch(pull([HOME_TOKEN], { maxDepth: Infinity }))
    const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

    cleanup()

    expect(removeHome(exported)).toBe(`
- x
  - a
    - =sort
      - Alphabetical
    - b
    - c
`)
  })

  it('merges an attribute imported with importText into an existing attribute of the destination', () => {
    store.dispatch([
      importText({
        text: `
          - a
            - =sort
              - Alphabetical
            - b
        `,
      }),
      (dispatch, getState) =>
        dispatch(
          importText({
            path: contextToPath(getState(), ['a'])!,
            text: `
- =sort
  - Alphabetical
- c`,
          }),
        ),
    ])

    const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

    expect(removeHome(exported)).toBe(`
- a
  - =sort
    - Alphabetical
  - b
  - c
`)
  })

  // The descendants of an attribute are loaded with it (see fetchDescendants), so a tree pasted inside an attribute is
  // committed atomically and still finds the duplicate.
  it('merges a tree pasted inside an attribute into a duplicate child of the attribute', async () => {
    vi.useFakeTimers()
    const { cleanup } = await initialize({ storage: 'memory' })

    store.dispatch([
      importText({
        text: `
          - a
            - =sort
              - Alphabetical
        `,
      }),
      (dispatch, getState) =>
        dispatch(
          importDataActionCreator({
            path: contextToPath(getState(), ['a', '=sort'])!,
            text: '- Alphabetical\n  - Desc',
          }),
        ),
    ])

    await vi.runOnlyPendingTimersAsync()

    const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

    cleanup()

    expect(removeHome(exported)).toBe(`
- a
  - =sort
    - Alphabetical
      - Desc
`)
  })
})

it('two root thoughts', async () => {
  const text = `- a
  - b
- c
  - d`
  const exported = await importExport(text)
  expect(exported.trim()).toBe(text)
})

it('skip root token', async () => {
  const text = `- ${HOME_TOKEN}
  - a
    - b
  - c
    - d
  `

  expect(await importExport(text)).toBe(`
- a
  - b
- c
  - d
`)
})

it('skip em token', async () => {
  const text = `- ${EM_TOKEN}
  - a
    - b
  - c
    - d
  `

  expect(await importExport(text)).toBe(`
- a
  - b
- c
  - d
`)
})

it("multiple li's", async () => {
  expect(
    await importExport(
      `
<li>one</li>
<li>two</li>
`,
    ),
  ).toBe(`
- one
- two
`)
})

// TODO
it.skip('nested lines separated by <br>', async () => {
  expect(
    await importExport(
      `
<li>x
  <ul>
    <li>a<br>b<br>c<br></li>
  </ul>
</li>
`,
    ),
  ).toBe(`
- x
  - a
  - b
  - c
`)
})

it("nested li's", async () => {
  expect(
    await importExport(
      `
<li>a<ul>
  <li>x</li>
  <li>y</li>
</ul></li>
`,
    ),
  ).toBe(`
- a
  - x
  - y
`)
})

it("<i> with nested li's", async () => {
  expect(
    await importExport(
      `
<li><i>a</i>
  <ul>
    <li>x</li>
    <li>y</li>
  </ul>
</li>
`,
    ),
  ).toBe(`
- *a*
  - x
  - y
`)
})

it("<span> with nested li's", async () => {
  expect(
    await importExport(
      `
<li><span>a</span>
  <ul>
    <li>x</li>
    <li>y</li>
  </ul>
</li>
`,
    ),
  ).toBe(`
- a
  - x
  - y
`)
})

// TODO
it.skip("empty thought with nested li's", async () => {
  expect(
    await importExport(
      `
<li>
  <ul>
    <li>x</li>
    <li>y</li>
  </ul>
</li>
`,
    ),
  ).toBe(`
  - x
  - y
`)
})

// TODO: Indentation is off
it.skip("do not add empty parent thought when empty li node has no nested li's", async () => {
  expect(
    await importExport(
      `
<li>
  a
  <ul>
    <li>b</li>
    <li>
      <b>c</b>
    </li>
  </ul>
</li>
`,
    ),
  ).toBe(`
- a
  - b
  - **c**
`)
})

it('strip inline tag in nested list', async () => {
  expect(
    await importExport(
      `
<li>a<span>fter</span>word<ul>
  <li>one <span>and</span> two</li>
  <li>y</li>
</ul></li>
`,
    ),
  ).toBe(`
- afterword
  - one and two
  - y
`)
})

// TODO: Broken after switch from importText to importData
it.skip('blank thoughts with subthoughts', async () => {
  expect(
    importExport(
      `<li>a
  <ul>
    <li>b
      <ul>
        <li>2019
          <ul>
            <li>7/27</li>
            <li>7/21</li>
            <li>7/17</li>
          </ul>
        </li>

        <li>
          <ul>
            <li>Integral Living Room</li>
            <li>Maitri 5</li>
            <li>DevCon</li>
          </ul>
        </li>

        <li>...
          <ul>
            <li>2018</li>
            <li>2017</li>
            <li>2016</code></pre>
            </li>
          </ul>
        </li>
      </ul>
    </li>
  </ul>
</li>
`,
    ),
  ).toBe(`
- a
  - b
    - 2019
      - 7/27
      - 7/21
      - 7/17
    - ${'' /* prevent trim_trailing_whitespace */}
      - Integral Living Room
      - Maitri 5
      - DevCon
    - ...
      - 2018
      - 2017
      - 2016
`)
})

it('import markdown', async () => {
  const text = `
# H1 
a
## H2
b
### H3
c
#### H4
d
##### H5
e
###### H6
f
  `

  expect(await importExport(text)).toBe(`
- H1
  - a
  - H2
    - b
    - H3
      - c
      - H4
        - d
        - H5
          - e
          - H6
            - f
`)
})

// https://github.com/cybersemics/em/issues/5172
it('import a dropped markdown file', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  const markdown = `# Fruits

- Apple
- Banana

# Vegetables

- Carrot
`

  store.dispatch([
    importText({ text: '- a' }),
    (dispatch, getState) =>
      dispatch(
        importFiles({
          path: contextToPath(getState(), ['a'])!,
          files: [
            {
              lastModified: Date.now(),
              name: 'test.md',
              size: markdown.length,
              text: async () => markdown,
            },
          ],
        }),
      ),
  ])

  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

  cleanup()

  expect(removeHome(exported)).toBe(`
- a
  - Fruits
    - Apple
    - Banana
  - Vegetables
    - Carrot
`)
})

// https://github.com/cybersemics/em/issues/5172
// Pasted markdown is imported with importText and a dropped markdown file is imported with importFiles. Both must give
// the same outline, so the same markdown is imported into two identical destinations, once through each.
it('import the same markdown with importText and importFiles', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  const markdown = `# Fruits

- Apple
  - Red
- Banana

## Citrus

- Orange

# Vegetables

- Carrot
`

  store.dispatch([
    importText({ text: '- text\n- files' }),
    (dispatch, getState) => dispatch(importText({ path: contextToPath(getState(), ['text'])!, text: markdown })),
    (dispatch, getState) =>
      dispatch(
        importFiles({
          path: contextToPath(getState(), ['files'])!,
          files: [{ lastModified: Date.now(), name: 'test.md', size: markdown.length, text: async () => markdown }],
        }),
      ),
  ])

  await vi.runOnlyPendingTimersAsync()

  const exportedText = exportContext(store.getState(), ['text'], 'text/plain')
  const exportedFiles = exportContext(store.getState(), ['files'], 'text/plain')

  cleanup()

  const expected = `
  - Fruits
    - Apple
      - Red
    - Banana
    - Citrus
      - Orange
  - Vegetables
    - Carrot`

  expect(exportedText).toBe(`- text${expected}`)
  expect(exportedFiles).toBe(`- files${expected}`)
})

// https://github.com/cybersemics/em/issues/5172
// The CSS id selector at the start of a line matches isMarkdown, but the file must still be imported as HTML.
it('import a dropped HTML file that looks like markdown', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  const html = `<html><head><style>
#main { color: red }
</style></head><body><ul><li>Fruits<ul><li>Apple</li><li>Banana</li></ul></li></ul></body></html>`

  store.dispatch([
    importText({ text: '- a' }),
    (dispatch, getState) =>
      dispatch(
        importFiles({
          path: contextToPath(getState(), ['a'])!,
          files: [{ lastModified: Date.now(), name: 'test.html', size: html.length, text: async () => html }],
        }),
      ),
  ])

  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

  cleanup()

  expect(removeHome(exported)).toBe(`
- a
  - Fruits
    - Apple
    - Banana
`)
})

// https://github.com/cybersemics/em/issues/5172
// HTML within code is text, so the file must still be imported as markdown, and the code must keep its tags as text.
it('import a dropped markdown file with HTML in its code', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  const markdown = `# Tags

- Wrap a list in \`<ul>\`
- Wrap an item in \`<li>\`

\`\`\`
<ul><li>Apple</li></ul>
\`\`\`
`

  store.dispatch([
    importText({ text: '- a' }),
    (dispatch, getState) =>
      dispatch(
        importFiles({
          path: contextToPath(getState(), ['a'])!,
          files: [{ lastModified: Date.now(), name: 'tags.md', size: markdown.length, text: async () => markdown }],
        }),
      ),
  ])

  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), ['a'], 'text/html')

  cleanup()

  expect(exported).toBe(`<ul>
  <li>a${EMPTY_SPACE}
    <ul>
      <li>Tags${EMPTY_SPACE}${EMPTY_SPACE}${EMPTY_SPACE}
        <ul>
          <li>Wrap a list in <code>&lt;ul&gt;</code></li>
          <li>Wrap an item in <code>&lt;li&gt;</code></li>
          <li>&lt;ul&gt;&lt;li&gt;Apple&lt;/li&gt;&lt;/ul&gt;${EMPTY_SPACE.repeat(5)}
            <ul>
              <li>=code</li>
            </ul>
          </li>
        </ul>
      </li>
    </ul>
  </li>
</ul>`)
})

// https://github.com/cybersemics/em/issues/5173
// Multiline markdown is routed like any other multiline content, so it is imported resumably by importFiles, which
// writes a resume manifest that importText never writes.
describe('at the resumable threshold', () => {
  // Content shorter than the threshold is committed atomically. Lower it so that a short paste is imported resumably.
  beforeEach(() => {
    testFlags.importResumableThreshold = 0
  })

  afterEach(() => {
    testFlags.importResumableThreshold = null
  })

  it('import pasted multiline markdown resumably', async () => {
    vi.useFakeTimers()
    const { cleanup } = await initialize({ storage: 'memory' })
    const setItem = vi.spyOn(localStorage, 'setItem')

    store.dispatch([
      importText({ text: '- a' }),
      importDataAtFirstMatch(['a'], {
        text: `# Fruits

- Apple
- Banana

# Vegetables

- Carrot`,
      }),
    ])

    await vi.runOnlyPendingTimersAsync()

    const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')
    const resumeManifestWritten = setItem.mock.calls.some(([key]) => key === 'resume-imports')

    cleanup()

    expect(removeHome(exported)).toBe(`
- a
  - Fruits
    - Apple
    - Banana
  - Vegetables
    - Carrot
`)
    expect(resumeManifestWritten).toBe(true)
  })

  // https://github.com/cybersemics/em/issues/5173
  // Single-line markdown is spliced into the thought at the caret by importText, which writes no resume manifest.

  // https://github.com/cybersemics/em/issues/3067
  it('import HTML that wraps lines of text as separate thoughts', async () => {
    vi.useFakeTimers()
    const { cleanup } = await initialize({ storage: 'memory' })

    store.dispatch([
      importText({ text: '- x' }),
      importDataAtFirstMatch(['x'], {
        html: `<span style="font-family: -apple-system;">- a\n- b</span>`,
        text: '- a\n- b',
      }),
    ])

    for (let i = 0; i < 20; i++) await vi.runOnlyPendingTimersAsync()

    const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

    cleanup()

    expect(removeHome(exported)).toBe(`
- x
  - a
  - b
`)
  })
})

it('commit a multiline paste shorter than the resumable threshold atomically', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })
  const setItem = vi.spyOn(localStorage, 'setItem')

  store.dispatch([importText({ text: '- a' }), importDataAtFirstMatch(['a'], { text: '- b\n- c' })])

  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')
  const resumeManifestWritten = setItem.mock.calls.some(([key]) => key === 'resume-imports')

  cleanup()

  expect(removeHome(exported)).toBe(`
- a
  - b
  - c
`)
  expect(resumeManifestWritten).toBe(false)
})

it('undo a multiline paste shorter than the resumable threshold in one step', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch(importText({ text: '- a' }))
  store.dispatch(importDataAtFirstMatch(['a'], { text: '- b\n- c' }))
  await vi.runOnlyPendingTimersAsync()

  store.dispatch(undo())
  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

  cleanup()

  expect(removeHome(exported)).toBe(`
- a
`)
})

it('insert a single pasted metaprogramming attribute inside the thought', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch([
    importText({ text: '- a' }),
    // the caret at the end of a
    (dispatch, getState) => dispatch(setCursorActionCreator({ path: contextToPath(getState(), ['a']), offset: 1 })),
    importDataAtFirstMatch(['a'], { text: '=pin' }),
  ])

  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

  cleanup()

  expect(removeHome(exported)).toBe(`
- a=pin
`)
})

// https://github.com/cybersemics/em/issues/3067
it('import multiline plain text as separate thoughts when its HTML has no structure', async () => {
  // HTML that wraps the plain text without giving it structure, as described in #3067
  const html = `<span style="font-family: -apple-system;">- a\n- b</span>`
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch([
    newThought({ value: 'x' }),
    (dispatch, getState) =>
      dispatch(importDataActionCreator({ path: contextToPath(getState(), ['x'])!, html, text: '- a\n- b' })),
  ])

  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

  cleanup()

  expect(removeHome(exported)).toBe(`
- x
  - a
  - b
`)
})

// The HTML is used whenever there is HTML, even when its text is the same as the plain text, so its formatting is kept.
it('keep the formatting of a pasted list with a line break between its items', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch([
    importText({ text: '- x' }),
    importDataAtFirstMatch(['x'], { html: '<ul>\n<li><b>a</b></li>\n<li>b</li>\n</ul>', text: 'a\nb' }),
  ])

  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

  cleanup()

  expect(removeHome(exported)).toBe(`
- x
  - **a**
  - b
`)
})

// https://github.com/cybersemics/em/issues/3067
// The lines of HTML that only wraps text are parsed as text, so markup that the HTML escaped stays text.
it('keep escaped markup as text in HTML that wraps lines of text', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch([
    importText({ text: '- x' }),
    importDataAtFirstMatch(['x'], {
      html: `<span style="font-family: -apple-system;">a &lt;b&gt;\nc</span>`,
      text: 'a &lt;b&gt;\nc',
    }),
  ])

  await vi.runOnlyPendingTimersAsync()

  const values = getChildrenRankedByContext(store.getState(), ['x']).map(child => child.value)

  cleanup()

  expect(values).toEqual(['a &lt;b&gt;', 'c'])
})

// Only HTML whose text is all inside the wrappers is parsed as text. An outline whose lines contain a colored <span> has
// its bullets and line breaks outside the <span>, so it keeps its colors.
it('keep the colors of an imported outline whose lines contain a colored span', () => {
  store.dispatch(importText({ text: '- x\n  - <span style="color: blue">a</span>\n  - b' }))

  const values = getChildrenRankedByContext(store.getState(), ['x']).map(child => child.value)

  expect(values).toEqual(['<span style="color: blue;">a</span>', 'b'])
})

// A <pre> that is all of the pasted HTML is parsed as text, as a wrapper is, so its lines become an outline.
it('import the lines of a pasted pre as thoughts', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch([
    importText({ text: '- x' }),
    importDataAtFirstMatch(['x'], { html: '<pre>- a\n  - b</pre>', text: '- a\n  - b' }),
  ])

  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

  cleanup()

  expect(removeHome(exported)).toBe(`
- x
  - a
    - b
`)
})

// A <pre> that is one of several blocks is parsed as HTML, so its lines are joined, since a thought is a single line.
it('join the lines of a pasted pre that is one of several blocks', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch([
    importText({ text: '- x' }),
    importDataAtFirstMatch(['x'], { html: '<ul><li>a</li><li><pre>b\nc</pre></li></ul>', text: 'a\nb\nc' }),
  ])

  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

  cleanup()

  expect(removeHome(exported)).toBe(`
- x
  - a
  - b c
`)
})

it('splice pasted single-line markdown into the thought', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })
  const setItem = vi.spyOn(localStorage, 'setItem')

  store.dispatch([importText({ text: '- a' }), importDataAtFirstMatch(['a'], { text: '# Fruits' })])

  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')
  const resumeManifestWritten = setItem.mock.calls.some(([key]) => key === 'resume-imports')

  cleanup()

  // no caret has been placed in the thought, so the text is spliced at offset 0
  expect(removeHome(exported)).toBe(`
- # Fruitsa
`)
  expect(resumeManifestWritten).toBe(false)
})

// TODO: Indentation broke when switching from importText to importData
it.skip(`import bold thoughts with bold descendants`, async () => {
  const text = `
    - a
    - c
      - d
        - **d1**
          - e
            - f
              - **g**
        - d2
        - d3
      - h
    - i
  `

  expect(await importExport(text)).toBe(`
- a
- c
  - d
    - **d1**
      - e
        - f
          - **g**
    - d2
    - d3
  - h
- i
`)
})

it('import a parent and child with single asterisks', async () => {
  const text = `
  - *a
    - *b
  `

  expect(await importExport(text)).toBe(`
- *a
  - *b
`)
})

it('encode single closing angled bracket', async () => {
  const text = `
- a
  - >b
    - c
  - d
  `

  expect(await importExport(text)).toBe(`
- a
  - >b
    - c
  - d
`)
})

it('ChatGPT output', async () => {
  const text = `
<html>
  <body>
    <p class="p1">
      <span class="s1"><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span></span
      ><span class="s2">Foam</span>
    </p>
    <p class="p2">
      <span class="s1"><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span></span
      ><span class="s2">::</span><span class="s1"> (Archival or More Stable Options)</span>
    </p>
    <p class="p3">
      <span class="s1"><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span></span
      ><span class="s2">Ethafoam</span>
    </p>
    <p class="p4">
      <span class="s1"
        ><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span>Durable, closed-cell polyethylene
        foam</span
      >
    </p>
    <p class="p4">
      <span class="s1"
        ><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span>Used in conservation and
        sculpture</span
      >
    </p>
    <p class="p4">
      <span class="s1"
        ><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span>Resistant to crumbling and
        degradation</span
      >
    </p>
    <p class="p3">
      <span class="s1"><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span></span
      ><span class="s2">XPS Foam (Extruded Polystyrene, e.g., Dow Blue Board, Owens Corning Foamular)</span>
    </p>
    <p class="p4">
      <span class="s1"
        ><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span>Finer cell structure than standard
        Styrofoam</span
      >
    </p>
    <p class="p4">
      <span class="s1"
        ><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span>Carves cleanly and holds detail
        well</span
      >
    </p>
    <p class="p4">
      <span class="s1"
        ><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span>More stable over time</span
      >
    </p>
    <p class="p3">
      <span class="s1"><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span></span
      ><span class="s2">Gatorboard</span>
    </p>
    <p class="p4">
      <span class="s1"
        ><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span>Rigid foam board with
        archival-quality facing</span
      >
    </p>
    <p class="p4">
      <span class="s1"
        ><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span>Good for structural elements or
        mixed-media sculpture</span
      >
    </p>
    <p class="p4">
      <span class="s1"
        ><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span>Does not warp easily</span
      >
    </p>
    <p class="p3">
      <span class="s1"><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span></span
      ><span class="s2">HDU Foam (High-Density Urethane, e.g., Precision Board, Sign Foam)</span>
    </p>
    <p class="p4">
      <span class="s1"
        ><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span>Fine-detail carving foam used in
        signage and sculpture</span
      >
    </p>
    <p class="p4">
      <span class="s1"
        ><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span>More stable and archival than
        standard polystyrene foams</span
      >
    </p>
    <p class="p4">
      <span class="s1"
        ><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span>Can be painted and coated without
        heavy priming</span
      >
    </p>
    <p class="p2">
      <span class="s1"><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span></span
      ><span class="s2">✗</span><span class="s1"> (Non-Archival or Less Stable Options)</span>
    </p>
    <p class="p3">
      <span class="s1"><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span></span
      ><span class="s2">Styrofoam (Expanded Polystyrene, EPS)</span>
    </p>
    <p class="p4">
      <span class="s1"
        ><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span>Degrades over time</span
      >
    </p>
    <p class="p4">
      <span class="s1"
        ><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span>Can off-gas chemicals</span
      >
    </p>
    <p class="p4">
      <span class="s1"
        ><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span>Sensitive to light and heat</span
      >
    </p>
    <p class="p3">
      <span class="s1"><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span></span
      ><span class="s2">Standard Polyurethane Foam</span>
    </p>
    <p class="p4">
      <span class="s1"
        ><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span>Prone to yellowing and breaking
        down</span
      >
    </p>
    <p class="p4">
      <span class="s1"
        ><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span>Can release VOCs over time</span
      >
    </p>
    <p class="p4">
      <span class="s1"
        ><span class="Apple-tab-span"> </span>•<span class="Apple-tab-span"> </span>Not ideal for long-term sculpture
        preservation</span
      >
    </p>
  </body>
</html>
  `

  // TODO
  // ChatGPT may include text at the end, after the bulleted list

  /*
    <p class="p5"><span class="s1"></span><br /></p>
    <p class="p6">
      <span class="s1">For a </span><span class="s2">cheap but stable</span
      ><span class="s1"> option, XPS Foam is a good choice. If </span><span class="s2">archival quality</span
      ><span class="s1"> is a priority, Ethafoam or HDU Foam is better.</span>
    </p>
  */

  expect(await importExport(text)).toBe(`
- Foam
  - :: (Archival or More Stable Options)
    - Ethafoam
      - Durable, closed-cell polyethylene foam
      - Used in conservation and sculpture
      - Resistant to crumbling and degradation
    - XPS Foam (Extruded Polystyrene, e.g., Dow Blue Board, Owens Corning Foamular)
      - Finer cell structure than standard Styrofoam
      - Carves cleanly and holds detail well
      - More stable over time
    - Gatorboard
      - Rigid foam board with archival-quality facing
      - Good for structural elements or mixed-media sculpture
      - Does not warp easily
    - HDU Foam (High-Density Urethane, e.g., Precision Board, Sign Foam)
      - Fine-detail carving foam used in signage and sculpture
      - More stable and archival than standard polystyrene foams
      - Can be painted and coated without heavy priming
  - ✗ (Non-Archival or Less Stable Options)
    - Styrofoam (Expanded Polystyrene, EPS)
      - Degrades over time
      - Can off-gas chemicals
      - Sensitive to light and heat
    - Standard Polyurethane Foam
      - Prone to yellowing and breaking down
      - Can release VOCs over time
      - Not ideal for long-term sculpture preservation
`)
})

it('ChatGPT output saved to an HTML file and copied from the browser', async () => {
  // eslint-disable-next-line no-irregular-whitespace
  const text = `<meta charset='utf-8'><p class="p1" style="color: rgb(0, 0, 0); font-family: Times; font-size: medium; font-style: normal; font-variant-ligatures: normal; font-variant-caps: normal; font-weight: 400; letter-spacing: normal; orphans: 2; text-align: start; text-indent: 0px; text-transform: none; widows: 2; word-spacing: 0px; -webkit-text-stroke-width: 0px; white-space: normal; text-decoration-thickness: initial; text-decoration-style: initial; text-decoration-color: initial;"><span class="s1">•<span class="Apple-tab-span"><span> </span></span></span><span class="s2">Foam</span></p><p class="p2" style="color: rgb(0, 0, 0); font-family: Times; font-size: medium; font-style: normal; font-variant-ligatures: normal; font-variant-caps: normal; font-weight: 400; letter-spacing: normal; orphans: 2; text-align: start; text-indent: 0px; text-transform: none; widows: 2; word-spacing: 0px; -webkit-text-stroke-width: 0px; white-space: normal; text-decoration-thickness: initial; text-decoration-style: initial; text-decoration-color: initial;"><span class="s1"><span class="Apple-tab-span"></span>•<span class="Apple-tab-span"><span> </span></span></span><span class="s2">::</span><span class="s1"><span> </span>(Archival or More Stable Options)</span></p><p class="p3" style="color: rgb(0, 0, 0); font-family: Times; font-size: medium; font-style: normal; font-variant-ligatures: normal; font-variant-caps: normal; font-weight: 400; letter-spacing: normal; orphans: 2; text-align: start; text-indent: 0px; text-transform: none; widows: 2; word-spacing: 0px; -webkit-text-stroke-width: 0px; white-space: normal; text-decoration-thickness: initial; text-decoration-style: initial; text-decoration-color: initial;"><span class="s1"><span class="Apple-tab-span"></span>•<span class="Apple-tab-span"><span> </span></span></span><span class="s2">Ethafoam</span></p><p class="p4" style="color: rgb(0, 0, 0); font-family: Times; font-size: medium; font-style: normal; font-variant-ligatures: normal; font-variant-caps: normal; font-weight: 400; letter-spacing: normal; orphans: 2; text-align: start; text-indent: 0px; text-transform: none; widows: 2; word-spacing: 0px; -webkit-text-stroke-width: 0px; white-space: normal; text-decoration-thickness: initial; text-decoration-style: initial; text-decoration-color: initial;"><span class="s1"><span class="Apple-tab-span"></span>•<span class="Apple-tab-span"><span> </span></span>Durable, closed-cell polyethylene foam</span></p><p class="p4" style="color: rgb(0, 0, 0); font-family: Times; font-size: medium; font-style: normal; font-variant-ligatures: normal; font-variant-caps: normal; font-weight: 400; letter-spacing: normal; orphans: 2; text-align: start; text-indent: 0px; text-transform: none; widows: 2; word-spacing: 0px; -webkit-text-stroke-width: 0px; white-space: normal; text-decoration-thickness: initial; text-decoration-style: initial; text-decoration-color: initial;"><span class="s1"><span class="Apple-tab-span"></span>•<span class="Apple-tab-span"><span> </span></span>Used in conservation and sculpture</span></p><p class="p4" style="color: rgb(0, 0, 0); font-family: Times; font-size: medium; font-style: normal; font-variant-ligatures: normal; font-variant-caps: normal; font-weight: 400; letter-spacing: normal; orphans: 2; text-align: start; text-indent: 0px; text-transform: none; widows: 2; word-spacing: 0px; -webkit-text-stroke-width: 0px; white-space: normal; text-decoration-thickness: initial; text-decoration-style: initial; text-decoration-color: initial;"><span class="s1"><span class="Apple-tab-span"></span>•<span class="Apple-tab-span"><span> </span></span>Resistant to crumbling and degradation</span></p><p class="p3" style="color: rgb(0, 0, 0); font-family: Times; font-size: medium; font-style: normal; font-variant-ligatures: normal; font-variant-caps: normal; font-weight: 400; letter-spacing: normal; orphans: 2; text-align: start; text-indent: 0px; text-transform: none; widows: 2; word-spacing: 0px; -webkit-text-stroke-width: 0px; white-space: normal; text-decoration-thickness: initial; text-decoration-style: initial; text-decoration-color: initial;"><span class="s1"><span class="Apple-tab-span"></span>•<span class="Apple-tab-span"><span> </span></span></span><span class="s2">XPS Foam (Extruded Polystyrene, e.g., Dow Blue Board, Owens Corning Foamular)</span></p><p class="p4" style="color: rgb(0, 0, 0); font-family: Times; font-size: medium; font-style: normal; font-variant-ligatures: normal; font-variant-caps: normal; font-weight: 400; letter-spacing: normal; orphans: 2; text-align: start; text-indent: 0px; text-transform: none; widows: 2; word-spacing: 0px; -webkit-text-stroke-width: 0px; white-space: normal; text-decoration-thickness: initial; text-decoration-style: initial; text-decoration-color: initial;"><span class="s1"><span class="Apple-tab-span"></span>•<span class="Apple-tab-span"><span> </span></span>Finer cell structure than standard Styrofoam</span></p>`

  // TODO: Why the extra space after :: ?

  expect(await importExport(text)).toBe(`
- Foam
  - ::  (Archival or More Stable Options)
    - Ethafoam
      - Durable, closed-cell polyethylene foam
      - Used in conservation and sculpture
      - Resistant to crumbling and degradation
    - XPS Foam (Extruded Polystyrene, e.g., Dow Blue Board, Owens Corning Foamular)
      - Finer cell structure than standard Styrofoam
`)
})

it('strip <style>...</style>', async () => {
  const actual =
    await importExport(`<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN" "http://www.w3.org/TR/html4/strict.dtd">
<html>
  <head>
  <style>
  p {color: #000000}
  </style>
  </head>
<body>
  test
</body>
</html>`)
  expect(actual).toBe(`
- test
`)
})

it('strip <style type="text/css">...</style>', async () => {
  const actual =
    await importExport(`<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN" "http://www.w3.org/TR/html4/strict.dtd">
<html>
  <head>
  <style type="text/css">
  p {color: #000000}
  </style>
  </head>
<body>
  test
</body>
</html>`)
  expect(actual).toBe(`
- test
`)
})

// https://github.com/cybersemics/em/issues/6567
it('does not let a quote in a pasted color add an event handler to the thought', async () => {
  const exported = await importExport(
    `<ul><li><font color='x" onmouseover="alert(1)'>a</font></li><li>b</li></ul>`,
    'text/html',
  )

  expect(exported).toBe(`<ul>
  <li>${HOME_TOKEN}${EMPTY_SPACE}
    <ul>
      <li>a</li>
      <li>b</li>
    </ul>
  </li>
</ul>`)
})

it('empty parent', async () => {
  const text = `- ${''}
  - x`

  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch([
    newThought({}),
    (dispatch, getState) => dispatch(importDataActionCreator({ path: contextToPath(getState(), [''])!, text })),
  ])

  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

  cleanup()

  expect(exported).toBe(`- ${HOME_TOKEN}
  - ${''}
    - x`)
})

// TODO: Why does foo not appear in the export?
// Confirmed that the input is being detected as a single line and editThought is called in the importText reducer.
// Works as expected in the browser.
it.skip('insert single-line HTML at end of thought', async () => {
  const html = `<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN" "http://www.w3.org/TR/html4/strict.dtd">
<html>
<head>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
<meta http-equiv="Content-Style-Type" content="text/css">
<title></title>
<meta name="Generator" content="Cocoa HTML Writer">
<meta name="CocoaVersion" content="2575.4">
<style type="text/css">
p.p1 {margin: 0.0px 0.0px 0.0px 0.0px; font: 9.0px Helvetica; color: #000000}
</style>
</head>
<body>
<p class="p1"><i>foo</i></p>
</body>
</html>
`
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch([
    newThought({ value: 'a' }),
    (dispatch, getState) => dispatch(importDataActionCreator({ path: contextToPath(getState(), ['a'])!, html })),
  ])

  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

  cleanup()

  expect(exported).toBe(`- ${HOME_TOKEN}
  - a*foo*`)
})

it('paste em text with browser-injected meta charset as inline, not subthought', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch([
    newThought({ value: 'a' }),
    (dispatch, getState) =>
      dispatch(
        importDataActionCreator({
          path: contextToPath(getState(), ['a'])!,
          html: `<meta charset='utf-8'>Hello`,
          text: 'Hello',
          isEmText: true,
        }),
      ),
  ])

  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

  cleanup()

  expect(exported).toBe(`- ${HOME_TOKEN}
  - aHello`)
})

it('paste em text with formatted html and meta charset as inline', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch([
    newThought({ value: 'a' }),
    (dispatch, getState) =>
      dispatch(
        importDataActionCreator({
          path: contextToPath(getState(), ['a'])!,
          html: `<meta charset='utf-8'><b>Hello</b>`,
          text: 'Hello',
          isEmText: true,
        }),
      ),
  ])

  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/html')

  cleanup()

  expect(exported).toContain('<b>Hello</b>')
  expect(exported).not.toContain('<meta')
})

// https://github.com/cybersemics/em/pull/6283#pullrequestreview-5868347122
it('paste uncolored em text into colored text without taking on its color', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  const value = '<font color="#00d26a">aaa ccc</font>'
  store.dispatch([
    newThought({ value }),
    // the caret between "aaa " and "ccc"
    (dispatch, getState) => dispatch(setCursorActionCreator({ path: contextToPath(getState(), [value])!, offset: 4 })),
    (dispatch, getState) =>
      dispatch(
        importDataActionCreator({
          path: contextToPath(getState(), [value])!,
          html: 'eee',
          text: 'eee',
          isEmText: true,
        }),
      ),
  ])

  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/html')

  cleanup()

  expect(exported).toContain('<font color="#00d26a">aaa </font>eee<font color="#00d26a">ccc</font>')
})

// https://github.com/cybersemics/em/issues/3960
// Captured from the iOS pasteboard, which decorates what em wrote: a meta charset, an inline style block on
// the outer list, and Apple-converted-space. isEmText is false because the text/em marker cannot ride the
// async Clipboard API that WebKit requires, so none of that is cleaned up before the html is parsed.
it('paste an iOS pasteboard copy of em thoughts, preserving formatting', async () => {
  const html = `<head><meta charset="UTF-8"></head><ul style="caret-color: rgb(0, 0, 0); color: rgb(0, 0, 0); font-style: normal; font-weight: 400; text-align: start; white-space: normal; -webkit-text-stroke-width: 0px;"><li>a<span class="Apple-converted-space"> </span><ul><li><u>One</u></li><li><strike>Two</strike></li><li><span style="color: rgb(170, 128, 255);">Three</span></li><li><span style="background-color: rgb(0, 199, 230);">Four</span></li></ul></li></ul>`

  const exported = await importExport(html, 'text/html')

  expect(exported).toContain('<u>One</u>')
  expect(exported).toContain('<strike>Two</strike>')
  expect(exported).toContain('color: rgb(170, 128, 255)')
  expect(exported).toContain('background-color: rgb(0, 199, 230)')
})

it('insert single-line HTML copied from Windows desktop Chrome at end of thought', async () => {
  const html = `<html>
<body>
<!--StartFragment-->foo<!--EndFragment-->
</body>
</html>`
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch([
    newThought({ value: 'a' }),
    (dispatch, getState) => dispatch(importDataActionCreator({ path: contextToPath(getState(), ['a'])!, html })),
  ])

  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

  cleanup()

  expect(exported).toBe(`- ${HOME_TOKEN}
  - afoo`)
})

// https://github.com/cybersemics/em/issues/6289
it('does not insert the clipboard fragment markers of Chrome on Windows into a thought', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  const value = 'aaaa bbbb cccc'
  store.dispatch([
    newThought({ value }),
    // the caret between "bbbb " and "cccc"
    (dispatch, getState) => dispatch(setCursorActionCreator({ path: contextToPath(getState(), [value])!, offset: 10 })),
    (dispatch, getState) =>
      dispatch(
        importDataActionCreator({
          path: contextToPath(getState(), [value])!,
          html: `<html>
<body>
<!--StartFragment-->eee <!--EndFragment-->
</body>
</html>`,
          text: 'eee ',
          isEmText: true,
        }),
      ),
  ])

  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/html')

  cleanup()

  expect(exported).toContain('aaaa bbbb eee cccc')
  expect(exported).not.toContain('Fragment')
})

it('insert single-line HTML copied from Mac desktop Chrome at end of thought', async () => {
  const html = `<meta charset='utf-8'>foo`
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch([
    newThought({ value: 'a' }),
    (dispatch, getState) => dispatch(importDataActionCreator({ path: contextToPath(getState(), ['a'])!, html })),
  ])

  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

  cleanup()

  expect(exported).toBe(`- ${HOME_TOKEN}
  - afoo`)
})

// https://github.com/cybersemics/em/issues/4161
it('strip formatting from single-line HTML copied from a web page', async () => {
  // the text/html that Chrome writes to the clipboard when a code block on a web page is copied
  const html = `<pre style="color: rgb(31, 35, 40); font-style: normal; font-variant-ligatures: normal; font-variant-caps: normal; font-weight: 400; letter-spacing: normal; orphans: 2; text-align: start; text-indent: 0px; text-transform: none; widows: 2; word-spacing: 0px; -webkit-text-stroke-width: 0px; text-decoration-thickness: initial; text-decoration-style: initial; text-decoration-color: initial; padding: 16px; background-color: rgb(246, 248, 250); border-radius: 6px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13.6px;"><code>Hello world of beautiful people</code></pre>`
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch(newThought({ value: 'a' }))
  // capture the path before the import, since the pasted text changes the value of the thought
  const path = contextToPath(store.getState(), ['a'])!
  store.dispatch(importDataActionCreator({ path, html, text: 'Hello world of beautiful people' }))

  await vi.runOnlyPendingTimersAsync()

  // read the raw value, since exporting as text/plain would strip the formatting
  const value = getThoughtById(store.getState(), head(path))!.value

  cleanup()

  expect(value).toBe('aHello world of beautiful people')
})

// https://github.com/cybersemics/em/issues/4161
it('separate the text of adjacent block elements when stripping formatting from single-line HTML', async () => {
  // Block elements are only inserted inside a thought when they parse to a single block. htmlToJson runs adjacent block
  // elements together when they have no attributes, and splits them into separate thoughts when they do, so only
  // HTML without attributes reaches the space added between them (#6451).
  const html = `<table><tr><td>Name</td><td><b>Value</b> here</td></tr></table>`
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch(newThought({ value: 'a' }))
  // capture the path before the import, since the pasted text changes the value of the thought
  const path = contextToPath(store.getState(), ['a'])!
  store.dispatch(importDataActionCreator({ path, html, text: 'Name\tValue here' }))

  await vi.runOnlyPendingTimersAsync()

  // read the raw value, since exporting as text/plain would strip the formatting
  const value = getThoughtById(store.getState(), head(path))!.value

  cleanup()

  expect(value).toBe('aName <b>Value</b> here')
})

it('import a heading and paragraph copied from a web page as separate thoughts', async () => {
  // The text/html that Chrome writes to the clipboard when a heading and paragraph on a web page are copied. Chrome
  // writes the spaces around <b> as <span> </span>, which the parser drops (#6450), so they are plain spaces here.
  const html = `<h2 style="color: rgb(31, 35, 40); font-family: sans-serif;">Heading here</h2><p style="color: rgb(31, 35, 40); font-family: sans-serif;">Some <b>para</b> text</p>`
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch([
    newThought({ value: 'a' }),
    (dispatch, getState) =>
      dispatch(
        importDataActionCreator({
          path: contextToPath(getState(), ['a'])!,
          html,
          text: 'Heading here\nSome para text',
        }),
      ),
  ])

  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

  cleanup()

  expect(removeHome(exported)).toBe(`
- a
  - Heading here
  - Some **para** text
`)
})

// https://github.com/cybersemics/em/issues/4161
it('keep basic formatting within the text when stripping formatting from single-line HTML', async () => {
  const html = `<p style="font-family: sans-serif;">Some <strong style="color: rgb(255, 0, 0);">bold</strong>, <i>italic</i>, <em>emphasized</em>, <s>struck</s>, <del>deleted</del> and <code>code</code> text</p>`
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch(newThought({ value: 'a' }))
  // capture the path before the import, since the pasted text changes the value of the thought
  const path = contextToPath(store.getState(), ['a'])!
  store.dispatch(
    importDataActionCreator({ path, html, text: 'Some bold, italic, emphasized, struck, deleted and code text' }),
  )

  await vi.runOnlyPendingTimersAsync()

  // read the raw value, since exporting as text/plain would strip the formatting
  const value = getThoughtById(store.getState(), head(path))!.value

  cleanup()

  expect(value).toBe(
    'aSome <strong>bold</strong>, <i>italic</i>, <em>emphasized</em>, <strike>struck</strike>, <strike>deleted</strike> and <code>code</code> text',
  )
})

// https://github.com/cybersemics/em/issues/4161
it('unwrap formatting that covers all of the text when stripping formatting from single-line HTML', async () => {
  // the text/html that Google Docs writes to the clipboard, which wraps every copy in a <b> that is not bold
  const html = `<meta charset='utf-8'><b style="font-weight:normal;" id="docs-internal-guid-6c3b2a1e-7fff-1a2b-3c4d-5e6f7a8b9c0d"><span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;"><i>Hello world</i></span></b>`
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch(newThought({ value: 'a' }))
  // capture the path before the import, since the pasted text changes the value of the thought
  const path = contextToPath(store.getState(), ['a'])!
  store.dispatch(importDataActionCreator({ path, html, text: 'Hello world' }))

  await vi.runOnlyPendingTimersAsync()

  // read the raw value, since exporting as text/plain would strip the formatting
  const value = getThoughtById(store.getState(), head(path))!.value

  cleanup()

  expect(value).toBe('aHello world')
})

// https://github.com/cybersemics/em/issues/4161
it('keep escaped markup as text when stripping formatting from single-line HTML', async () => {
  // a code block on a web page that shows HTML source, as Chrome writes it to the clipboard
  const html = `<pre style="background-color: rgb(246, 248, 250);"><code>&lt;b&gt;bold&lt;/b&gt; &amp; more</code></pre>`
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch(newThought({ value: 'a' }))
  // capture the path before the import, since the pasted text changes the value of the thought
  const path = contextToPath(store.getState(), ['a'])!
  store.dispatch(importDataActionCreator({ path, html, text: '&lt;b&gt;bold&lt;/b&gt; &amp; more' }))

  await vi.runOnlyPendingTimersAsync()

  // read the raw value, since exporting as text/plain would strip the formatting
  const value = getThoughtById(store.getState(), head(path))!.value

  cleanup()

  expect(value).toBe('a&lt;b&gt;bold&lt;/b&gt; &amp; more')
})

// https://github.com/cybersemics/em/issues/4161
it('keep the spacing of the text when stripping formatting from single-line HTML', async () => {
  const html = `<p style="font-family: sans-serif;">東京\u3000大阪 a&nbsp;&nbsp;b 10\u202f%</p>`
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch(newThought({ value: 'a' }))
  // capture the path before the import, since the pasted text changes the value of the thought
  const path = contextToPath(store.getState(), ['a'])!
  store.dispatch(importDataActionCreator({ path, html, text: '東京\u3000大阪 a\u00a0\u00a0b 10\u202f%' }))

  await vi.runOnlyPendingTimersAsync()

  // read the raw value, since exporting as text/plain would strip the formatting
  const value = getThoughtById(store.getState(), head(path))!.value

  cleanup()

  expect(value).toBe('a東京\u3000大阪 a  b 10\u202f%')
})

it('insert a single HTML paragraph whose markup wraps across lines inside the thought', async () => {
  const html = `<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN" "http://www.w3.org/TR/html4/strict.dtd">
<html>
<head>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
<meta http-equiv="Content-Style-Type" content="text/css">
<title></title>
<meta name="Generator" content="Cocoa HTML Writer">
<meta name="CocoaVersion" content="2575.4">
<style type="text/css">
p.p1 {margin: 0.0px 0.0px 0.0px 0.0px; font: 9.0px Helvetica; color: #000000}
</style>
</head>
<body>
<p class="p1"><i>foo
bar</i></p>
</body>
</html>
`
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch([
    newThought({ value: 'a' }),
    (dispatch, getState) => dispatch(importDataActionCreator({ path: contextToPath(getState(), ['a'])!, html })),
  ])

  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

  cleanup()

  // The newline is whitespace within the paragraph, so the paragraph is a single thought. The italics are unwrapped
  // because they cover all of the inserted text.
  expect(exported).toBe(`- ${HOME_TOKEN}
  - afoo bar`)
})

it('do not insert html with list items as a single-line', async () => {
  const html = `<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN" "http://www.w3.org/TR/html4/strict.dtd">
<html>
<head>
<meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
<meta http-equiv="Content-Style-Type" content="text/css">
<title></title>
<meta name="Generator" content="Cocoa HTML Writer">
<meta name="CocoaVersion" content="2575.4">
<style type="text/css">
p.p1 {margin: 0.0px 0.0px 0.0px 0.0px; font: 9.0px Helvetica; color: #000000}
</style>
</head>
<body>
<ul><li>a</li><li>b</li><li>c</li></ul>
</body>
</html>
`
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch([
    newThought({ value: 'x' }),
    (dispatch, getState) => dispatch(importDataActionCreator({ path: contextToPath(getState(), ['x'])!, html })),
  ])

  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

  cleanup()

  expect(exported).toBe(`- ${HOME_TOKEN}
  - x
    - a
    - b
    - c`)
})

describe('paste over a selection', () => {
  beforeEach(createTestApp)
  afterEach(cleanupTestApp)

  // https://github.com/cybersemics/em/issues/5154
  it('replaces the selected text when the selection starts inside a formatting tag', async () => {
    act(() => {
      store.dispatch([importText({ text: '- one <b>two</b> three' }), setCursor(['one <b>two</b> three'])])
    })

    await act(vi.runOnlyPendingTimersAsync)

    const thought = await findCursor()
    expect(thought).toBeTruthy()
    // "two", the bold word, as the user highlights it before pasting over it
    selectRange(thought!, 4, 7)

    await act(async () => {
      store.dispatch((dispatch, getState) =>
        dispatch(
          importDataActionCreator({
            path: contextToPath(getState(), ['one <b>two</b> three'])!,
            text: 'three',
          }),
        ),
      )
    })

    const state = store.getState()
    expect(getThoughtById(state, head(state.cursor!))!.value).toBe('one three three')
  })

  // https://github.com/cybersemics/em/issues/5232
  it('trims the trailing space of single-line HTML pasted over the selection', async () => {
    act(() => {
      store.dispatch([importText({ text: '- One two' })])
    })

    await act(vi.runOnlyPendingTimersAsync)

    const thought = await findCursor()
    expect(thought).toBeTruthy()
    selectRange(thought!, 'One '.length, 'One two'.length)

    // Copied within em, whose HTML is inserted as is, unlike external HTML or plain text, which importData trims itself.
    await act(async () => {
      store.dispatch((dispatch, getState) =>
        dispatch(
          importDataActionCreator({
            path: contextToPath(getState(), ['One two'])!,
            html: "<meta charset='utf-8'>One ",
            isEmText: true,
          }),
        ),
      )
    })

    const state = store.getState()
    expect(getThoughtById(state, head(state.cursor!))!.value).toBe('One One')
    expect(state.cursorOffset).toBe('One One'.length)
  })

  // The emoji space must survive the trim of the whitespace before the emoji (#5232).
  it('separates an emoji from the thought after trimming the leading space of single-line HTML pasted before it', async () => {
    act(() => {
      store.dispatch([importText({ text: '- Hello' })])
    })

    await act(vi.runOnlyPendingTimersAsync)

    const thought = await findCursor()
    expect(thought).toBeTruthy()
    selectRange(thought!, 0, 0)

    await act(async () => {
      store.dispatch((dispatch, getState) =>
        dispatch(
          importDataActionCreator({
            path: contextToPath(getState(), ['Hello'])!,
            html: "<meta charset='utf-8'> 🧠",
            isEmText: true,
          }),
        ),
      )
    })

    const state = store.getState()
    expect(getThoughtById(state, head(state.cursor!))!.value).toBe('🧠 Hello')
    expect(state.cursorOffset).toBe('🧠 '.length)
  })

  // A leading no-break space is not trimmed, as when typing, so it must not shift the caret either.
  it('places the caret after single-line HTML pasted with a leading no-break space', async () => {
    act(() => {
      store.dispatch([importText({ text: '- Baz' })])
    })

    await act(vi.runOnlyPendingTimersAsync)

    const thought = await findCursor()
    expect(thought).toBeTruthy()
    selectRange(thought!, 0, 0)

    await act(async () => {
      store.dispatch((dispatch, getState) =>
        dispatch(
          importDataActionCreator({
            path: contextToPath(getState(), ['Baz'])!,
            html: "<meta charset='utf-8'>&nbsp;Bar",
            isEmText: true,
          }),
        ),
      )
    })

    const state = store.getState()
    expect(getThoughtById(state, head(state.cursor!))!.value).toBe('&nbsp;BarBaz')
    expect(state.cursorOffset).toBe('\u00a0Bar'.length)
  })
})

// https://github.com/cybersemics/em/issues/6514
// Callers pass the plain text as it is, and importData escapes it, since it is text rather than markup.
it('escapes HTML special characters in pasted plain text', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch([
    newThought({ value: '' }),
    (dispatch, getState) =>
      dispatch(importDataActionCreator({ path: contextToPath(getState(), [''])!, text: 'a <b> & "c"' })),
  ])
  await vi.runOnlyPendingTimersAsync()

  const exported = exportContext(store.getState(), HOME_PATH, 'text/html')

  cleanup()

  expect(exported).toContain('<li>a &lt;b&gt; &amp; "c"</li>')
})

describe('Roam', () => {
  afterEach(() => {
    testFlags.importResumableThreshold = null
  })

  // An empty array is valid JSON but not a Roam export, which has at least one page, so it is pasted as text.
  it('pastes [] as text rather than as a Roam export with no pages', async () => {
    vi.useFakeTimers()
    const { cleanup } = await initialize({ storage: 'memory' })

    store.dispatch([
      importText({ text: '- x' }),
      // the caret at the end of x
      (dispatch, getState) => dispatch(setCursorActionCreator({ path: contextToPath(getState(), ['x']), offset: 1 })),
      importDataAtFirstMatch(['x'], { text: '[]' }),
    ])
    await vi.runOnlyPendingTimersAsync()

    const exported = exportContext(store.getState(), HOME_PATH, 'text/plain')

    cleanup()

    expect(removeHome(exported)).toBe(`
- x[]
`)
  })

  it('imports a Roam export of several pages with the emails of their authors', async () => {
    vi.useFakeTimers()
    const { cleanup } = await initialize({ storage: 'memory' })

    /** Returns a Roam block created and edited by the given authors. */
    const roamBlock = (string: string, uid: string, createEmail: string, editEmail: string, time: number) => ({
      string,
      'create-email': createEmail,
      'edit-email': editEmail,
      'create-time': time,
      'edit-time': time - 1,
      uid,
    })
    const text = JSON.stringify([
      {
        title: 'Fruits',
        children: [
          roamBlock('Apple', 'UK11200', 'test_create@gmail.com', 'test_edit@gmail.com', 1600111381583),
          roamBlock('Orange', 'UK11233', 'test_create@yahoo.com', 'test_edit@yahoo.com', 1600111383054),
        ],
      },
      {
        title: 'Veggies',
        children: [roamBlock('Broccoli', 'BK11200', 'test_create@gmail.com', 'test_edit@gmail.com', 1600111381600)],
      },
    ])
    store.dispatch(importDataActionCreator({ path: HOME_PATH, text }))
    for (let i = 0; i < 20; i++) await vi.runOnlyPendingTimersAsync()

    const exported = removeHome(exportContext(store.getState(), HOME_PATH, 'text/plain'))

    cleanup()

    expect(exported).toBe(`
- Fruits
  - Apple
    - =create-email
      - test_create@gmail.com
    - =edit-email
      - test_edit@gmail.com
  - Orange
    - =create-email
      - test_create@yahoo.com
    - =edit-email
      - test_edit@yahoo.com
- Veggies
  - Broccoli
    - =create-email
      - test_create@gmail.com
    - =edit-email
      - test_edit@gmail.com
`)
  })

  // A Roam export of one page with no blocks parses to a single thought, but it is a page to import rather than text
  // to insert inside the thought at the caret.
  it('imports a Roam export of one empty page as a thought rather than inserting it in the thought at the caret', async () => {
    vi.useFakeTimers()
    const { cleanup } = await initialize({ storage: 'memory' })

    const text = JSON.stringify([{ title: 'Page', children: [] }])
    store.dispatch([
      newThought({ value: 'x' }),
      (dispatch, getState) => dispatch(importDataActionCreator({ path: contextToPath(getState(), ['x'])!, text })),
    ])
    for (let i = 0; i < 20; i++) await vi.runOnlyPendingTimersAsync()

    const exported = removeHome(exportContext(store.getState(), HOME_PATH, 'text/plain'))

    cleanup()

    expect(exported).toBe(`
- x
  - Page
`)
  })

  const roamExport = [
    {
      title: 'Page',
      children: [
        {
          uid: 'uid0',
          string: 'b0',
          'create-time': 1_600_000_000_000,
          'create-email': 'a@example.com',
          'edit-time': 1_600_000_500_000,
          children: [],
        },
        {
          uid: 'uid1',
          string: 'b1',
          'create-time': 1_600_000_000_000,
          'create-email': 'a@example.com',
          'edit-time': 1_600_000_500_000,
          children: [],
        },
      ],
    },
  ]

  // Every Roam block has a =create-email attribute, so a Roam export is imported by importFiles whatever its size. The
  // threshold is lowered to 0 for an export too large for the router to parse, which importFiles parses itself. A
  // pretty-printed export spans several lines.
  it.each([
    ['a single-line export', JSON.stringify(roamExport), null],
    ['a single-line export too large for the router to parse', JSON.stringify(roamExport), 0],
    ['a pretty-printed export', JSON.stringify(roamExport, null, 2), null],
  ])('imports %s as its outline', async (_, text, threshold) => {
    vi.useFakeTimers()
    const { cleanup } = await initialize({ storage: 'memory' })
    testFlags.importResumableThreshold = threshold

    store.dispatch(importDataActionCreator({ path: HOME_PATH, text }))
    for (let i = 0; i < 20; i++) await vi.runOnlyPendingTimersAsync()

    const exported = removeHome(exportContext(store.getState(), HOME_PATH, 'text/plain'))

    cleanup()

    expect(exported).toBe(`
- Page
  - b0
    - =create-email
      - a@example.com
  - b1
    - =create-email
      - a@example.com
`)
  })
})
