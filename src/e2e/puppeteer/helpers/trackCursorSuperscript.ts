import { page } from '../session'

/** Record each change to the cursor's badge until stopped, including frames with no badge. */
const trackCursorSuperscript = () =>
  page.evaluateHandle(() => {
    const counts: string[] = []
    let frame: number
    /** Sample the current row again in case the toggle replaced it. */
    const sample = () => {
      const count = document.querySelector('[data-editing=true] [role=superscript]')?.textContent ?? 'missing'
      if (count !== counts.at(-1)) counts.push(count)
      frame = requestAnimationFrame(sample)
    }
    sample()
    return async () => {
      // The final DOM wait can resolve before the browser paints that count.
      await new Promise(requestAnimationFrame)
      cancelAnimationFrame(frame)
      return counts
    }
  })

export default trackCursorSuperscript
