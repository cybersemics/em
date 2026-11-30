import isKeyboardShown from '../../iOS/helpers/isKeyboardShown'
import paste from '../../iOS/helpers/paste'
import waitUntil from '../../iOS/helpers/waitUntil'
import getPageToScreen from '../helpers/getPageToScreen'
import touchPath from '../helpers/touchPath'

/** The editable whose caret handle is dragged: the note, or the thought beside it. */
type Target = 'note' | 'thought'

describe('note', () => {
  // https://github.com/cybersemics/em/issues/6393
  it('the caret handle follows the finger out of a note and back, as in a thought', async () => {
    await paste(`
      - Aaa
        - =note
          - Bbb ccc
        - Ddd eee
    `)
    await browser.$('[aria-label="note-editable"]').waitForExist()
    const pageToScreen = await getPageToScreen()

    /**
     * Places the caret between the first and second words of the target, drags its caret handle past Aaa's bullet and
     * back past the end of the text without lifting, and returns where the caret ended. Each target's text is seven
     * characters long, so a caret that follows the finger back ends at offset 7 in either.
     */
    const dragCaretHandle = async (target: Target) => {
      /** Measures, in the page, where to tap the target and the path to drag its caret handle along. */
      const measure = () =>
        browser.execute((target: Target) => {
          const editable =
            target === 'note'
              ? document.querySelector('[aria-label="note-editable"]')!
              : Array.from(document.querySelectorAll('[data-editable]')).find(el => el.textContent === 'Ddd eee')!
          const text = editable.firstChild!
          /** Returns the rect of a collapsed range at the given offset in the target's text. */
          const caretRect = (offset: number) => {
            const range = document.createRange()
            range.setStart(text, offset)
            range.collapse(true)
            return range.getClientRects()[0]
          }
          const between = caretRect(4)
          const end = caretRect(text.textContent!.length)
          const bullet = document.querySelector('[aria-label="bullet"]')!.getBoundingClientRect()
          // Chrome draws the caret handle just below the caret.
          const handleY = between.bottom + 12
          return {
            tap: { x: between.left, y: (between.top + between.bottom) / 2 },
            handle: { x: between.left, y: handleY },
            outside: { x: bullet.left - 10, y: handleY },
            end: { x: end.left + 10, y: handleY },
          }
        }, target)

      const [tap] = await pageToScreen([(await measure()).tap])
      if (target === 'thought') {
        // The first tap on a thought sets the cursor, the second opens the keyboard, and a third on the caret shows
        // the caret handle.
        await touchPath([tap])
        await browser.pause(800)
        await touchPath([tap])
        await waitUntil(isKeyboardShown)
        await browser.pause(800)
      }
      await touchPath([tap])
      await waitUntil(isKeyboardShown)

      // A touch on the caret handle is consumed by Chrome, so a touchstart on the page means the drag missed it.
      await browser.execute(() => {
        const w = window as Window & { pageTouches?: number }
        w.pageTouches = 0
        window.addEventListener('touchstart', () => w.pageTouches!++, { capture: true, passive: true })
      })

      // The page can move when the keyboard opens, so the path is measured once it has.
      const points = await measure()
      await touchPath(await pageToScreen([points.handle, points.outside, points.end]))

      return {
        missedHandle: !!(await browser.execute(() => (window as Window & { pageTouches?: number }).pageTouches)),
        caret: await browser.execute((target: Target) => {
          const editable =
            target === 'note'
              ? document.querySelector('[aria-label="note-editable"]')!
              : Array.from(document.querySelectorAll('[data-editable]')).find(el => el.textContent === 'Ddd eee')!
          const selection = window.getSelection()!
          if (!selection.focusNode || !editable.contains(selection.focusNode)) return null
          const range = document.createRange()
          range.selectNodeContents(editable)
          range.setEnd(selection.focusNode, selection.focusOffset)
          return { focused: document.activeElement === editable, offset: range.toString().length }
        }, target),
        keyboard: await isKeyboardShown(),
      }
    }

    // A thought is the reference rather than a fixed outcome: some Chrome versions clear the selection when a caret
    // handle is dragged out of any editable, a thought's included (Chrome 152), and the bug is a note doing worse than
    // a thought.
    const thought = await dragCaretHandle('thought')
    const note = await dragCaretHandle('note')

    expect(thought.missedHandle).toBe(false)
    expect(note.missedHandle).toBe(false)
    expect(note).toEqual(thought)
  })
})
