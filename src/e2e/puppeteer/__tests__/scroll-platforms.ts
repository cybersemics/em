import { KnownDevices } from 'puppeteer'
import clickThought from '../helpers/clickThought'
import closeKeyboard from '../helpers/closeKeyboard'
import deviceEmulation from '../helpers/deviceEmulation'
import { startGesture, swipeWithDuration } from '../helpers/gesture'
import getThoughtTop from '../helpers/getThoughtTop'
import getVisibleThoughtBounds from '../helpers/getVisibleThoughtBounds'
import paste from '../helpers/paste'
import press from '../helpers/press'
import scrollTo from '../helpers/scrollTo'
import waitForBrowserSettled from '../helpers/waitForBrowserSettled'
import waitForCursor from '../helpers/waitForCursor'
import { page } from '../session'

describe.each([
  { platform: 'Android', device: KnownDevices['Pixel 5'], minStretch: 5, maxStretch: 25 },
  {
    platform: 'desktop with touch',
    minStretch: -1,
    maxStretch: 1,
    device: {
      ...KnownDevices['Pixel 5'],
      userAgent:
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      viewport: { ...KnownDevices['Pixel 5'].viewport, isMobile: false },
    },
  },
])('$platform scroll bounds', ({ device, minStretch, maxStretch }) => {
  deviceEmulation.useForSuite(device)

  it('keeps scrolling clamped and stretches only on Android during a downward pull', async () => {
    await paste(`
      - a
      - b
      - c
      - d
      - e
      - f
      - g
      - h
      - i
      - j
      - k
      - l
      - m
        - n
        - o
        - p
        - q
        - r
        - s
        - t
        - u
        - v
        - w
        - x
        - y
        - z
          - 1
            - 2
              - 3
    `)

    await clickThought('m')
    await scrollTo(200)
    await clickThought('z')
    await waitForCursor('z')
    await press('ArrowDown')
    await waitForCursor('1')
    await press('ArrowDown')
    await waitForCursor('2')
    await press('ArrowDown')
    await waitForCursor('3')
    await waitForBrowserSettled()
    const { minScrollY } = await getVisibleThoughtBounds()
    await scrollTo(minScrollY)
    await waitForBrowserSettled()

    const topAtBoundary = await getThoughtTop('1')
    const navTop = await page.$eval('[aria-label="nav"]', nav => nav.getBoundingClientRect().top)
    const gesture = await startGesture({ xStart: 350, yStart: 100 })
    await gesture.move('d', { segmentLength: 200 })
    await waitForBrowserSettled()
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - minScrollY)).toBeLessThan(1)
    const stretch = (await getThoughtTop('1')) - topAtBoundary
    expect(stretch).toBeGreaterThan(minStretch)
    expect(stretch).toBeLessThan(maxStretch)
    const navHeld = await page.$eval('[aria-label="nav"]', nav => nav.getBoundingClientRect().top)
    expect(Math.abs(navHeld - navTop - stretch)).toBeLessThan(1)
    await gesture.end()
    await page.waitForFunction(
      top => Math.abs(document.querySelector('[aria-label="nav"]')!.getBoundingClientRect().top - top) < 1,
      {},
      navTop,
    )
    expect(Math.abs((await getThoughtTop('1')) - topAtBoundary)).toBeLessThan(1)
  })
})

describe('Android scroll momentum', () => {
  deviceEmulation.useForSuite(KnownDevices['Pixel 5'])

  beforeEach(async () => {
    await paste(`
      - A
      - B
      - C
      - D
      - E
      - F
      - G
      - H
      - I
      - J
      - K
      - L
      - M
      - N
      - O
      - P
      - Q
      - R
      - S
      - T
      - U
      - V
        - W
          - X
            - Y
              - Z
    `)
    await clickThought('V')
    await clickThought('W')
    await clickThought('X')
    await clickThought('Y')
    await clickThought('Z')
    await waitForCursor('Z')
    await closeKeyboard()
    await page.waitForFunction(
      () => !Array.from(document.querySelectorAll('[data-editable]')).some(editable => editable.textContent === 'A'),
    )
  })

  /** Records native scroll positions before the app can correct them. */
  const recordNativeScroll = async () =>
    page.evaluateHandle(() => {
      const positions: number[] = []
      /** Records the compositor position before the clamp can replace it. */
      const onScroll = () => positions.push(window.scrollY)
      window.addEventListener('scroll', onScroll, { capture: true })
      return { positions, onScroll }
    })

  // https://github.com/cybersemics/em/pull/5400#pullrequestreview-5853782026
  it('keeps the focused thought above the breadcrumb during a held downward drag', async () => {
    await scrollTo(0)
    await waitForBrowserSettled()
    const boundary = await page.evaluate(() => window.scrollY)
    expect(boundary).toBeGreaterThan(50)
    await scrollTo(boundary + 100)
    await waitForBrowserSettled()

    const motion = await recordNativeScroll()
    const swipe = await startGesture({ xStart: 350, yStart: 150 })
    try {
      await swipe.move('d', { segmentLength: 420 })
      await waitForBrowserSettled()
      const positions = await page.evaluate(motion => motion.positions, motion)
      expect(positions.length).toBeGreaterThan(0)
      expect(Math.min(...positions)).toBeGreaterThanOrEqual(boundary - 1)
      expect(Math.abs((await page.evaluate(() => window.scrollY)) - boundary)).toBeLessThanOrEqual(1)

      await swipe.move('u', { segmentLength: 80 })
      await page.waitForFunction(min => window.scrollY > min + 50, {}, boundary)
    } finally {
      await swipe.end()
      await page.evaluate(motion => window.removeEventListener('scroll', motion.onScroll, true), motion)
      await motion.dispose()
    }
  })

  // https://github.com/cybersemics/em/pull/5400
  it('stops at the visible boundary without repeatedly overshooting after a flick', async () => {
    await scrollTo(0)
    await waitForBrowserSettled()
    const minScrollY = await page.evaluate(() => window.scrollY)
    expect(minScrollY).toBeGreaterThan(50)
    const { maxScrollY } = await getVisibleThoughtBounds()
    await scrollTo(maxScrollY)
    await waitForBrowserSettled()

    const motion = await recordNativeScroll()
    try {
      // Release short of the boundary with enough momentum to reach it even on a busy runner.
      const scrollAtRelease = await swipeWithDuration({
        from: { x: 350, y: 100 },
        to: { x: 350, y: 530 },
        duration: 400,
      })
      expect(scrollAtRelease).toBeGreaterThan(minScrollY + 1)
      await page.waitForFunction(min => Math.abs(window.scrollY - min) <= 1, {}, minScrollY)
      await page.evaluate(async () => {
        for (let frame = 0; frame < 8; frame++) await new Promise(requestAnimationFrame)
      })
      const positions = await page.evaluate(motion => motion.positions, motion)
      expect(positions.filter(y => y < minScrollY - 1).length).toBeLessThanOrEqual(1)
      expect(Math.abs((await page.evaluate(() => window.scrollY)) - minScrollY)).toBeLessThanOrEqual(1)

      const nextSwipe = await startGesture({ xStart: 350, yStart: 500 })
      await nextSwipe.move('u', { segmentLength: 100 })
      await page.waitForFunction(min => window.scrollY > min + 50, {}, minScrollY)
      await nextSwipe.end()
    } finally {
      await page.evaluate(motion => window.removeEventListener('scroll', motion.onScroll, true), motion)
      await motion.dispose()
    }
  })
})
