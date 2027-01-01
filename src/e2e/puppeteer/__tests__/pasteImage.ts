import { HOME_TOKEN } from '../../../constants'
import clickThought from '../helpers/clickThought'
import exportThoughts from '../helpers/exportThoughts'
import paste from '../helpers/paste'
import press from '../helpers/press'
import setClipboardImage from '../helpers/setClipboardImage'
import waitForAlert from '../helpers/waitForAlert'
import waitForCursor from '../helpers/waitForCursor'

vi.setConfig({ testTimeout: 20000 })

// https://github.com/cybersemics/em/issues/6726
it('alerts that a pasted image cannot be imported, and does not insert it into the thought', async () => {
  await paste(`
    - a
    - b
  `)
  await clickThought('a')
  await press('End')
  await setClipboardImage()
  await press('Insert', { shift: true })
  await waitForAlert('Clipboard images cannot be imported.')

  await clickThought('b')
  await waitForCursor('b')

  // the HTML export carries the image, which the plain text export would not show
  expect((await exportThoughts({ mimeType: 'text/html' })).replace(/\s*\n\s*/g, '')).toBe(
    `<ul><li>${HOME_TOKEN}<ul><li>a</li><li>b</li></ul></li></ul>`,
  )
})
