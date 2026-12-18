/**
 * IOS Safari undo tests.
 * Uses WDIO test runner with Mocha framework.
 */
import dismissAlert from '../helpers/dismissAlert'
import isKeyboardShown from '../helpers/isKeyboardShown'
import keyboard from '../helpers/keyboard'
import nativeUndo from '../helpers/nativeUndo'
import newThought from '../helpers/newThought'
import setSelection from '../helpers/setSelection'
import tapToolbar from '../helpers/tapToolbar'
import waitForEditable from '../helpers/waitForEditable'
import waitForElement from '../helpers/waitForElement'
import waitUntil from '../helpers/waitUntil'

describe('Undo', () => {
  // https://github.com/cybersemics/em/issues/4984
  it('native undo deletes the thought after the edits made on top of it have been undone', async () => {
    await newThought('Makre')

    // Replace "kre" with "ke" as the iOS keyboard does when it autocorrects a word. Auto-Correction is off on shared
    // BrowserStack devices, so the replacement is typed over a selection, which WebKit records as the single native
    // undo step the autocorrection would. Both characters are sent in one call so that em records a single edit as
    // well; sent separately they are two, and the autocorrection would then take two undos rather than one.
    await setSelection(2, 5)
    await browser.keys('ke')
    await waitForEditable('Make')

    await newThought()

    // Undo the new thought.
    await nativeUndo()
    await browser.waitUntil(() => browser.execute(() => document.querySelectorAll('[data-editable]').length === 1), {
      timeout: 15000,
      timeoutMsg: 'the first native undo did not remove the new thought',
    })

    // Undo the autocorrection.
    await nativeUndo()
    await waitForEditable('Makre')

    // Undo the thought itself. WebKit dispatches the gesture's beforeinput only while its own undo stack has a step to
    // undo, and it registers a step only for the edits it performed itself, so the gesture stops reaching em while em
    // still has thoughts to undo.
    await nativeUndo()
    try {
      await waitForElement('[aria-label="empty-thoughtspace"]', { timeout: 15000 })
    } catch {
      const values = await browser.execute(() =>
        Array.from(document.querySelectorAll('[data-editable]')).map(element => element.innerHTML),
      )
      throw new Error(`The third native undo did not delete the thought. Thoughts: ${JSON.stringify(values)}`)
    }

    // Undoing the thought unmounts the editable the gesture's own history step belonged to, so repeat the whole
    // sequence: the gestures have to keep reaching em on a second pass as well.
    await newThought('Lovr')
    await setSelection(2, 4)
    await browser.keys('ve')
    await waitForEditable('Love')

    await newThought()

    await nativeUndo()
    await browser.waitUntil(() => browser.execute(() => document.querySelectorAll('[data-editable]').length === 1), {
      timeout: 15000,
      timeoutMsg: 'the first native undo of the second pass did not remove the new thought',
    })

    await nativeUndo()
    await waitForEditable('Lovr')

    await nativeUndo()
    try {
      await waitForElement('[aria-label="empty-thoughtspace"]', { timeout: 15000 })
    } catch {
      const values = await browser.execute(() =>
        Array.from(document.querySelectorAll('[data-editable]')).map(element => element.innerHTML),
      )
      throw new Error(
        `The third native undo of the second pass did not delete the thought. Thoughts: ${JSON.stringify(values)}`,
      )
    }
  })

  // https://github.com/cybersemics/em/issues/6589
  it('Redo of a thought that Undo removed opens the keyboard on it', async () => {
    await newThought('Test')
    await waitUntil(isKeyboardShown)
    // The alert covers the toolbar.
    await dismissAlert()

    // Undo removes the only thought, which closes the keyboard.
    await tapToolbar('Undo')
    await waitForElement('[aria-label="empty-thoughtspace"]')
    await waitUntil(async () => !(await isKeyboardShown()))
    await dismissAlert()

    await tapToolbar('Redo')
    await waitForEditable('Test')
    await browser.waitUntil(isKeyboardShown, {
      timeoutMsg: 'The keyboard did not open after Redo restored the thought.',
    })

    // The keyboard types into the restored thought, at the end where the caret was.
    await keyboard.type('1')
    await waitForEditable('Test1')
  })
})
