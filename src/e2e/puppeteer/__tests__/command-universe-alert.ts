import clickThought from '../helpers/clickThought'
import command from '../helpers/command'
import dismissAlert from '../helpers/dismissAlert'
import paste from '../helpers/paste'
import waitForAlert from '../helpers/waitForAlert'
import { page } from '../session'

// https://github.com/cybersemics/em/issues/6733
it('shows an unavailable-command alert above the desktop Command Universe and clears it without closing the search', async () => {
  await page.setViewport({ width: 1280, height: 800 })
  await paste('- a')
  await clickThought('a')

  await command('Redo', { inputType: 'commandPalette' })
  await waitForAlert("Redo isn't available right now")

  // A visible DOM node can still be covered by the dialog's full-screen scrim. Hit-test the message itself.
  const alertIsInFront = await page.$eval('[data-testid="alert-content"]', alert => {
    const { x, y, width, height } = alert.getBoundingClientRect()
    return alert.contains(document.elementFromPoint(x + width / 2, y + height / 2))
  })
  expect(alertIsInFront).toBe(true)

  await dismissAlert()

  expect(await page.$eval('input[aria-label="Search for a command"]', input => input.value)).toBe('Redo')
  expect(await page.$eval('[role="option"][aria-selected="true"]', option => option.getAttribute('aria-label'))).toBe(
    'Redo',
  )
})
