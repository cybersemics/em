import { act } from 'react'
import MimeType from '../../@types/MimeType'
import { EMPTY_SPACE, EM_TOKEN, HOME_PATH, HOME_TOKEN } from '../../constants'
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

/** Helper function that initializes the store, imports html into the root, and exports it as plaintext to make easily readable assertions. This is async because importFiles is async. */
const importExport = async (
  html: string,
  outputFormat: MimeType = 'text/plain',
  { isEmText }: { isEmText?: boolean } = {},
) => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })
  store.dispatch(importDataActionCreator({ html, isEmText }))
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

// https://github.com/cybersemics/em/issues/2826
it('import a list item that contains only a line break as an empty thought', async () => {
  const actual = await importExport(`<ul><li>a<ul><li>b</li></ul></li><li>c</li><li><br></li></ul>`)
  expect(actual).toBe(`
- a
  - b
- c
- ${''}
`)
})

// https://github.com/cybersemics/em/issues/2826
// Chrome starts the HTML of a copied list whose last bullet is empty with an extra, unclosed <li>.
it('import a list with an empty last bullet copied from Chrome on Windows', async () => {
  const actual = await importExport(`<html>
<body>
<!--StartFragment--><ul style="color: rgb(0, 0, 0); font-size: medium;"><li><li>a</li><li>b</li><li><br></li></ul><!--EndFragment-->
</body>
</html>`)
  expect(actual).toBe(`
- a
- b
- ${''}
`)
})

// https://github.com/cybersemics/em/issues/2826
// Only the <li> that Chrome adds is removed, which has no closing tag in a list whose last bullet is closed.
it.each([
  ['closing tags', '<ul><li></li><li>a</li><li><br></li></ul>'],
  ['omitted closing tags', '<ul><li><li>a<li><br></ul>'],
])('preserve an empty first bullet in a list with %s and an empty last bullet', async (_, html) => {
  const actual = await importExport(html)
  expect(actual).toBe(`
- ${''}
- a
- ${''}
`)
})

// https://github.com/cybersemics/em/issues/2826
it('preserve an empty first bullet in a list with omitted closing tags', async () => {
  const actual = await importExport('<ul><li><li>a<li>b</ul>')
  expect(actual).toBe(`
- ${''}
- a
- b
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

// TODO: Needs to be rewritten to avoid converting from HTML -> JSON -> text -> HTML. See commit.
it.skip('should paste text properly that is copied from WebStorm', async () => {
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

// https://github.com/cybersemics/em/issues/6576
it('import each paragraph of an imported RTF file that starts with formatting as a thought', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  const rtf = '{\\rtf1\\ansi \\b bold\\b0  plain\\par next line}'

  store.dispatch([
    importText({ text: '- a' }),
    (dispatch, getState) =>
      dispatch(
        importFiles({
          path: contextToPath(getState(), ['a'])!,
          files: [{ lastModified: Date.now(), name: 'notes.rtf', size: rtf.length, text: async () => rtf }],
        }),
      ),
  ])

  await vi.runOnlyPendingTimersAsync()

  const values = getChildrenRankedByContext(store.getState(), ['a']).map(child => child.value)

  cleanup()

  expect(values).toEqual(['<b>bold</b> plain', 'next line'])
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

  expect(await importExport(text)).toBe(`
- Foam
  - :: (Archival or More Stable Options)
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

// https://github.com/cybersemics/em/issues/6571
it('keep the asterisks in the text of pasted HTML as text', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch([
    importText({ text: '- x' }),
    importDataAtFirstMatch(['x'], { html: '<ul><li>**a**</li><li>b</li></ul>', text: '**a**\nb' }),
  ])
  for (let i = 0; i < 20; i++) await vi.runOnlyPendingTimersAsync()

  const values = getChildrenRankedByContext(store.getState(), ['x']).map(child => child.value)

  cleanup()

  expect(values).toEqual(['**a**', 'b'])
})

// https://github.com/cybersemics/em/issues/6571
it('keep a minus sign that starts a line of the source of pasted HTML', async () => {
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch([
    importText({ text: '- x' }),
    importDataAtFirstMatch(['x'], {
      html: '<ul><li>Temperature:\n-5 degrees</li><li>b</li></ul>',
      text: 'Temperature: -5 degrees\nb',
    }),
  ])
  for (let i = 0; i < 20; i++) await vi.runOnlyPendingTimersAsync()

  const values = getChildrenRankedByContext(store.getState(), ['x']).map(child => child.value)

  cleanup()

  expect(values).toEqual(['Temperature: -5 degrees', 'b'])
})

// https://github.com/cybersemics/em/issues/6572
describe('Markdown emphasis in pasted plain text', () => {
  it('keep asterisks with a space on both sides as text', async () => {
    vi.useFakeTimers()
    const { cleanup } = await initialize({ storage: 'memory' })

    store.dispatch([importText({ text: '- x' }), importDataAtFirstMatch(['x'], { text: '2 * 3 * 4\nb' })])
    for (let i = 0; i < 20; i++) await vi.runOnlyPendingTimersAsync()

    const values = getChildrenRankedByContext(store.getState(), ['x']).map(child => child.value)

    cleanup()

    expect(values).toEqual(['2 * 3 * 4', 'b'])
  })

  it('convert underscores around a word to italics', async () => {
    vi.useFakeTimers()
    const { cleanup } = await initialize({ storage: 'memory' })

    store.dispatch([importText({ text: '- x' }), importDataAtFirstMatch(['x'], { text: '_a_\nb' })])
    for (let i = 0; i < 20; i++) await vi.runOnlyPendingTimersAsync()

    const values = getChildrenRankedByContext(store.getState(), ['x']).map(child => child.value)

    cleanup()

    expect(values).toEqual(['<i>a</i>', 'b'])
  })

  it('keep escaped asterisks as asterisks', async () => {
    vi.useFakeTimers()
    const { cleanup } = await initialize({ storage: 'memory' })

    store.dispatch([importText({ text: '- x' }), importDataAtFirstMatch(['x'], { text: 'a \\*b\\*\nc' })])
    for (let i = 0; i < 20; i++) await vi.runOnlyPendingTimersAsync()

    const values = getChildrenRankedByContext(store.getState(), ['x']).map(child => child.value)

    cleanup()

    expect(values).toEqual(['a *b*', 'c'])
  })

  // A Markdown document is converted once, by markdownToText, rather than again as plain text afterwards.
  it('keep asterisks with a space on both sides in a Markdown document as text', async () => {
    vi.useFakeTimers()
    const { cleanup } = await initialize({ storage: 'memory' })

    store.dispatch([importText({ text: '- x' }), importDataAtFirstMatch(['x'], { text: '# Heading\n\n- 2 * 3 * 4' })])
    for (let i = 0; i < 20; i++) await vi.runOnlyPendingTimersAsync()

    const values = getChildrenRankedByContext(store.getState(), ['x', 'Heading']).map(child => child.value)

    cleanup()

    expect(values).toEqual(['2 * 3 * 4'])
  })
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

/** A copy em made of four formatted thoughts, as the iOS pasteboard returns it (#3960). */
const IOS_PASTEBOARD_HTML = `<head><meta charset="UTF-8"></head><ul style="caret-color: rgb(0, 0, 0); color: rgb(0, 0, 0); font-style: normal; font-weight: 400; text-align: start; white-space: normal; -webkit-text-stroke-width: 0px;"><li>a<span class="Apple-converted-space"> </span><ul><li><u>One</u></li><li><strike>Two</strike></li><li><span style="color: rgb(170, 128, 255);">Three</span></li><li><span style="background-color: rgb(0, 199, 230);">Four</span></li></ul></li></ul>`

// https://github.com/cybersemics/em/issues/3960
// Captured from the iOS pasteboard, which decorates what em wrote: a meta charset, an inline style block on
// the outer list, and Apple-converted-space. The copy is written through the async Clipboard API, where WebKit keeps
// the name of the em marker for a paste from the same origin but not its value, so the paste is recognized as em's own.
it('paste an iOS pasteboard copy of em thoughts, preserving formatting', async () => {
  const exported = await importExport(IOS_PASTEBOARD_HTML, 'text/html', { isEmText: true })

  expect(exported).toContain('<u>One</u>')
  expect(exported).toContain('<strike>Two</strike>')
  expect(exported).toContain('color: rgb(170, 128, 255)')
  expect(exported).toContain('background-color: rgb(0, 199, 230)')
})

// https://github.com/cybersemics/em/issues/2467
// The same paste from another origin or app does not see the em marker, so it is external: its colors are dropped and
// its formatting is kept.
it("drop the colors of pasteboard html that is not em's own, keeping its formatting", async () => {
  const exported = await importExport(IOS_PASTEBOARD_HTML, 'text/html')

  expect(exported).toContain('<u>One</u>')
  expect(exported).toContain('<strike>Two</strike>')
  expect(exported).not.toContain('color')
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
  // the text/html that Chrome writes to the clipboard when a heading and paragraph on a web page are copied
  const html = `<h2 style="color: rgb(31, 35, 40); font-family: sans-serif;">Heading here</h2><p style="color: rgb(31, 35, 40); font-family: sans-serif;">Some<span> </span><b>para</b><span> </span>text</p>`
  vi.useFakeTimers()
  const { cleanup } = await initialize({ storage: 'memory' })

  store.dispatch(newThought({ value: 'a' }))
  // capture the path before the import, since the pasted text changes the value of the thought
  const path = contextToPath(store.getState(), ['a'])!
  store.dispatch(importDataActionCreator({ path, html, text: 'Heading here\nSome para text' }))

  await vi.runOnlyPendingTimersAsync()

  // read the raw value, since exporting as text/plain would strip the formatting
  const value = getThoughtById(store.getState(), head(path))!.value

  cleanup()

  expect(value).toBe('aHeading here Some <b>para</b> text')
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

it('do not insert html with newlines as a single-line', async () => {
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

  expect(exported).toBe(`- ${HOME_TOKEN}
  - a
    - *foo bar*`)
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

// https://github.com/cybersemics/em/issues/2467
describe('colors of pasted HTML', () => {
  const html = '<ul><li><span style="color: red">a</span></li><li>b</li></ul>'

  it('drop the colors of HTML pasted from outside em as several thoughts', async () => {
    vi.useFakeTimers()
    const { cleanup } = await initialize({ storage: 'memory' })

    store.dispatch(importDataActionCreator({ path: HOME_PATH, html, text: 'a\nb' }))
    await vi.runOnlyPendingTimersAsync()

    const exported = exportContext(store.getState(), HOME_PATH, 'text/html')
    cleanup()

    expect(exported).not.toContain('color')
    expect(exported).toContain('<li>a</li>')
  })

  it('keep the colors of HTML copied from em and pasted as several thoughts', async () => {
    vi.useFakeTimers()
    const { cleanup } = await initialize({ storage: 'memory' })

    store.dispatch(importDataActionCreator({ path: HOME_PATH, html, text: 'a\nb', isEmText: true }))
    await vi.runOnlyPendingTimersAsync()

    const exported = exportContext(store.getState(), HOME_PATH, 'text/html')
    cleanup()

    expect(exported).toContain('<span style="color: red;">a</span>')
  })
})
