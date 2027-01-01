import { act, render, renderHook } from '@testing-library/react'
import { MotionValue, motion, processFrame, time } from 'motion/react'
import { createElement } from 'react'
import viewportStore from '../../stores/viewportStore'
import virtualKeyboardStore from '../../stores/virtualKeyboardStore'
import usePositionFixed from '../usePositionFixed'

const platform = vi.hoisted(() => ({ safari: false, capacitor: false }))

afterEach(() => {
  platform.safari = false
  platform.capacitor = false
})

vi.mock('../../browser', async importOriginal => ({
  ...(await importOriginal<typeof import('../../browser')>()),
  isSafari: () => platform.safari,
  isCapacitor: () => platform.capacitor,
}))

it('returns ref-free translation styles without rendering its consumer on height updates', () => {
  vi.useFakeTimers()
  const rendered = vi.fn()
  const { result, unmount } = renderHook(() => {
    rendered()
    return usePositionFixed({ fromBottom: true, height: 48, offset: 12 })
  })
  act(() => virtualKeyboardStore.update({ open: true }))
  rendered.mockClear()
  const translate = result.current.translate!
  ;[40, 80, 120, 160, 200].forEach(height => {
    act(() => {
      virtualKeyboardStore.update({ height })
      vi.advanceTimersByTime(20)
    })
    expect(translate.get()).toBe(`0 ${-height}px`)
  })
  expect(result.current).toMatchObject({ position: 'fixed', bottom: 'calc(env(safe-area-inset-bottom) + 12px)' })
  expect(result.current.translate).toBe(translate)
  expect(rendered).not.toHaveBeenCalled()
  unmount()
  act(() => {
    virtualKeyboardStore.update({ height: 250 })
    vi.advanceTimersByTime(20)
  })
  expect(translate.get()).toBe('0 -200px')
})

it('uses current height immediately when a consumer mounts mid-transition', () => {
  virtualKeyboardStore.update({ open: true, height: 125 })
  const { result, unmount } = renderHook(() => usePositionFixed({ fromBottom: true }))
  expect(result.current.translate!.get()).toBe('0 -125px')
  unmount()
})

it('keeps ordinary styles for top-anchored consumers', () => {
  const { result, unmount } = renderHook(() => usePositionFixed({ offset: 12 }))
  expect(result.current).toEqual({ position: 'fixed', top: 'calc(env(safe-area-inset-top) + 12px)', bottom: undefined })
  unmount()
})

it('keeps the absolute-position fallback on mobile Safari and translates without moving the anchor or rendering', () => {
  platform.safari = true
  vi.spyOn(document.body, 'scrollHeight', 'get').mockReturnValue(1000)
  viewportStore.update({ innerHeight: 800 })
  virtualKeyboardStore.update({ open: true, height: 100 })
  const rendered = vi.fn()
  const { result, unmount } = renderHook(() => {
    rendered()
    return usePositionFixed({ fromBottom: true, height: 48, offset: 12 })
  })
  expect(result.current.position).toBe('absolute')
  const top = result.current.top as MotionValue<string>
  expect(top.get()).toBe('calc(740px - env(safe-area-inset-bottom))')
  expect(result.current.translate!.get()).toBe('0 -100px')
  act(() => virtualKeyboardStore.update({ height: 200 }))
  expect(top.get()).toBe('calc(740px - env(safe-area-inset-bottom))')
  expect(result.current.translate!.get()).toBe('0 -200px')
  expect(rendered).toHaveBeenCalledOnce()
  unmount()
})

it('only moves the popup once the Safari keyboard reaches the bottom of a short document', () => {
  platform.safari = true
  vi.spyOn(document.body, 'scrollHeight', 'get').mockReturnValue(650)
  viewportStore.update({ innerHeight: 800 })
  virtualKeyboardStore.update({ open: true, height: 100 })
  const { result, unmount } = renderHook(() => usePositionFixed({ fromBottom: true, height: 48, offset: 12 }))
  expect((result.current.top as MotionValue<string>).get()).toBe('calc(590px - env(safe-area-inset-bottom))')
  expect(result.current.translate!.get()).toBe('0 0px')
  act(() => virtualKeyboardStore.update({ height: 200 }))
  expect(result.current.translate!.get()).toBe('0 -50px')
  unmount()
})

// https://github.com/cybersemics/em/pull/5787#issuecomment-7366817990
it('releases the document top when a bottom popup returns to fixed positioning on Safari', () => {
  platform.safari = true
  vi.spyOn(document.body, 'scrollHeight', 'get').mockReturnValue(1500)
  viewportStore.update({ innerHeight: 800 })
  virtualKeyboardStore.update({ open: true, height: 300 })

  /** Render the styles through Motion, which writes the animated top directly to the element. */
  const Popup = () =>
    createElement(motion.div, { role: 'status', style: usePositionFixed({ fromBottom: true, height: 48, offset: 36 }) })
  const { getByRole, unmount } = render(createElement(Popup))
  const { style } = getByRole('status')
  expect(style.position).toBe('absolute')
  expect(style.top).toContain('calc(')

  act(() => virtualKeyboardStore.update({ height: 0 }))
  act(() => processFrame(time.now() + 20))
  act(() => virtualKeyboardStore.update({ open: false }))
  act(() => processFrame(time.now() + 40))
  expect(style.position).toBe('fixed')
  expect(style.top || 'auto').toBe('auto')
  expect(style.bottom).toContain('36px')

  act(() => virtualKeyboardStore.update({ open: true, height: 300 }))
  act(() => processFrame(time.now() + 60))
  expect(style.position).toBe('absolute')
  expect(style.top).toContain('calc(')
  expect(style.bottom || 'auto').toBe('auto')
  unmount()
})
