import exportThoughts from '../helpers/exportThoughts'
import getEditingText from '../helpers/getEditingText'
import getSelection from '../helpers/getSelection'
import keyboard from '../helpers/keyboard'
import press from '../helpers/press'
import setClipboard from '../helpers/setClipboard'
import setSelection from '../helpers/setSelection'
import waitForEditable from '../helpers/waitForEditable'
import waitForEditingTextChange from '../helpers/waitForEditingTextChange'
import waitForThoughtspaceIdle from '../helpers/waitForThoughtspaceIdle'

vi.setConfig({ testTimeout: 20000 })

it('escapes typed HTML', async () => {
  await press('Enter', { delay: 10 })
  await keyboard.type('hello <b>world</b>')
  await press('Enter', { delay: 10 })

  const editable = await waitForEditable('hello &lt;b&gt;world&lt;/b&gt;')
  expect(editable).toBeTruthy()
})

it('preserves pasted HTML as text/html in bold case', async () => {
  await press('Enter', { delay: 10 })
  await setClipboard({ html: 'hello <b>world</b>', text: 'Plain text should be ignored when pasting as HTML.' })
  await press('Insert', { shift: true })
  const editable = await waitForEditable('hello <b>world</b>')
  expect(editable).toBeTruthy()
})

// TODO: Broken in due to reverting related code. See: #2814.
it.skip('preserves pasted HTML as text/html with text color and background color', async () => {
  await press('Enter', { delay: 10 })
  await setClipboard({
    html: '<font color="#000000" style="background-color: rgb(255, 136, 0);">Hello </font><font color="#000000" style="background-color: rgb(0, 214, 136);">World</font>',
    text: 'Plain text should be ignored when pasting as HTML.',
  })
  await press('Insert', { shift: true })

  const editable = await waitForEditable(
    '<span style="background-color: rgb(255, 136, 0);color: #000000;">Hello </span><span style="background-color: rgb(0, 214, 136);color: #000000;">World</span>',
  )
  expect(editable).toBeTruthy()
})

it('escapes pasted HTML as text/plain', async () => {
  await press('Enter', { delay: 10 })
  await setClipboard({ text: 'hello <b>world</b>' })
  await press('Insert', { shift: true })

  const editable = await waitForEditable('hello &lt;b&gt;world&lt;/b&gt;')
  expect(editable).toBeTruthy()
})

// https://github.com/cybersemics/em/issues/4730
it('inserts a space immediately after an emoji pasted at the beginning of a thought', async () => {
  await press('Enter')
  await keyboard.type('Hello')
  await waitForEditable('Hello')
  await press('Home')
  await setClipboard({ text: '🧠' })

  await press('Insert', { shift: true })

  await waitForEditingTextChange('Hello')
  expect(await getEditingText()).toBe('🧠 Hello')
  expect(await getSelection().focusOffset).toBe('🧠 '.length)
})

// https://github.com/cybersemics/em/issues/5297
it('replaces the selected text in a thought containing an HTML entity', async () => {
  await press('Enter')
  await keyboard.type('Foo & Bar')
  await waitForEditable('Foo &amp; Bar')
  await setClipboard({ text: 'Baz' })
  await setSelection('Foo & '.length, 'Foo & Bar'.length)

  await press('Insert', { shift: true })

  await waitForEditingTextChange('Foo &amp; Bar')
  expect(await getEditingText()).toBe('Foo &amp; Baz')
})

// https://github.com/cybersemics/em/issues/5297
it('cuts only the selected text from a thought containing an HTML entity', async () => {
  await press('Enter')
  await keyboard.type('Foo & BarBaz')
  await waitForEditable('Foo &amp; BarBaz')

  await setSelection('Foo & Bar'.length, 'Foo & BarBaz'.length)
  await press('x', { ctrl: true })
  await waitForEditingTextChange('Foo &amp; BarBaz')

  await setSelection('Foo & '.length, 'Foo & Bar'.length)
  await press('v', { ctrl: true })

  await waitForEditingTextChange('Foo &amp; Bar')
  expect(await getEditingText()).toBe('Foo &amp; Baz')
})

// https://github.com/cybersemics/em/issues/6289
it('does not save the clipboard fragment markers of Chrome on Windows into a thought', async () => {
  await press('Enter')
  await keyboard.type('aaaa bbbb cccc')
  await waitForEditable('aaaa bbbb cccc')
  // the HTML that Chrome on Windows puts on the clipboard, which wraps the copy in a document and fragment markers
  await setClipboard({
    html: '<html>\r\n<body>\r\n<!--StartFragment-->eee <!--EndFragment-->\r\n</body>\r\n</html>',
    text: 'eee ',
  })
  await setSelection('aaaa bbbb '.length, 'aaaa bbbb '.length)

  await press('Insert', { shift: true })

  await waitForEditingTextChange('aaaa bbbb cccc')
  expect(await getEditingText()).toBe('aaaa bbbb eee cccc')
})

// https://github.com/cybersemics/em/issues/6514
it.skip('imports a pasted Roam export as its pages and blocks', async () => {
  const roamExport = [
    {
      title: 'Page',
      children: [
        { uid: 'u0', string: 'b0', 'create-time': 1600000000000, 'create-email': 'a@example.com', children: [] },
      ],
    },
  ]
  await press('Enter')
  await waitForEditable('')
  await setClipboard({ text: JSON.stringify(roamExport) })

  await press('Insert', { shift: true })

  await waitForEditingTextChange('')
  await waitForThoughtspaceIdle()
  expect(await exportThoughts()).toBe(`
- Page
  - b0
    - =create-email
      - a@example.com
`)
})
