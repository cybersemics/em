import exportThoughts from '../helpers/exportThoughts'
import press from '../helpers/press'
import setClipboard from '../helpers/setClipboard'
import waitForEditable from '../helpers/waitForEditable'
import waitUntil from '../helpers/waitUntil'

vi.setConfig({ testTimeout: 20000, hookTimeout: 20000 })

// https://github.com/cybersemics/em/issues/6375
it.skip('imports each pasted HTML paragraph as its own thought', async () => {
  await press('Enter')
  await waitForEditable('')
  await setClipboard({ html: '<p>a</p>\n<p>b</p>\n<p>c</p>', text: 'a\nb\nc' })
  await press('Insert', { shift: true })
  // the paste replaces the empty thought
  await waitUntil(() => !Array.from(document.querySelectorAll('[data-editable]')).some(el => el.innerHTML === ''))

  expect(await exportThoughts()).toBe(`
- a
- b
- c
`)
})
