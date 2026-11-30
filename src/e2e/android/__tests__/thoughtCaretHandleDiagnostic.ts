// TEMPORARY diagnostic for #6393, to be removed before merge. It logs, without asserting, what dragging a thought's
// caret handle past its parent's bullet does to the selection on the CI device's Chrome, for comparison with the note.
import isKeyboardShown from '../../iOS/helpers/isKeyboardShown'
import paste from '../../iOS/helpers/paste'
import waitForEditable from '../../iOS/helpers/waitForEditable'
import waitUntil from '../../iOS/helpers/waitUntil'
import getPageToScreen from '../helpers/getPageToScreen'
import touchPath from '../helpers/touchPath'

describe('thought caret handle diagnostic', () => {
  it('logs the selection while a thought caret handle is dragged out and back', async () => {
    await paste(`
      - Aaa
        - Bbb ccc
    `)
    await waitForEditable('Bbb ccc')
    const pageToScreen = await getPageToScreen()

    /** Measures where to tap the thought and the path to drag its caret handle along. */
    const measure = () =>
      browser.execute(() => {
        const editable = Array.from(document.querySelectorAll('[data-editable]')).find(
          element => element.textContent === 'Bbb ccc',
        )!
        const text = editable.firstChild!
        /** Returns the rect of a collapsed range at the given offset in the thought's text. */
        const caretRect = (offset: number) => {
          const range = document.createRange()
          range.setStart(text, offset)
          range.collapse(true)
          return range.getClientRects()[0]
        }
        const between = caretRect(4)
        const end = caretRect(text.textContent!.length)
        const bullet = document.querySelector('[aria-label="bullet"]')!.getBoundingClientRect()
        const handleY = between.bottom + 12
        return {
          tap: { x: between.left, y: (between.top + between.bottom) / 2 },
          handle: { x: between.left, y: handleY },
          outside: { x: bullet.left - 10, y: handleY },
          end: { x: end.left + 10, y: handleY },
        }
      })

    const before = await measure()
    const [tap] = await pageToScreen([before.tap])
    await touchPath([tap]) // set the cursor
    await browser.pause(800)
    await touchPath([tap]) // open the keyboard
    await waitUntil(isKeyboardShown)
    await browser.pause(800)
    await touchPath([tap]) // tap the caret, which shows the caret handle

    const points = await measure()
    const path = await pageToScreen([points.handle, points.outside, points.end])

    await browser.execute(() => {
      const w = window as Window & { thoughtTestEvents?: string[] }
      const events: string[] = (w.thoughtTestEvents = [])
      document.addEventListener('selectionchange', () => {
        const selection = window.getSelection()!
        const node = selection.focusNode
        const editable = (node instanceof Element ? node : node?.parentElement)?.closest('[data-editable]')
        events.push(!node ? 'none' : editable ? `thought:${selection.focusOffset}` : `out:${node.nodeName}`)
      })
      window.addEventListener('touchstart', () => events.push('touchstart'), { capture: true, passive: true })
      window.addEventListener('focusout', () => events.push('focusout'), true)
    })

    await touchPath(path)

    const result = await browser.execute(() => ({
      events: (window as Window & { thoughtTestEvents?: string[] }).thoughtTestEvents,
      active: document.activeElement?.textContent ?? null,
      userAgent: navigator.userAgent,
    }))
    console.info(`thought caret handle: ${JSON.stringify({ path, ...result, keyboard: await isKeyboardShown() })}`)
  })
})
