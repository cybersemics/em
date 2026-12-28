import { createEvent, fireEvent, render, renderHook } from '@testing-library/react'
import { act, createElement } from 'react'
import { Provider } from 'react-redux'
import TreeThoughtPositioned from '../../@types/TreeThoughtPositioned'
import useClampScroll from '../../hooks/useClampScroll'
import usePositionedThoughts from '../../hooks/usePositionedThoughts'
import store from '../../stores/app'
import viewportStore from '../../stores/viewportStore'
import initStore from '../../test-helpers/initStore'
import LayoutTree from '../LayoutTree'

// Motion captures requestAnimationFrame at import time. Route frames through the test clock installed by initStore.
vi.hoisted(() => {
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
    setTimeout(() => callback(performance.now()), 16),
  )
})

vi.mock('../../browser', async importOriginal => {
  const actual = await importOriginal<typeof import('../../browser')>()
  return { ...actual, hasElasticOverscroll: true, isIOS: true, isTouch: true }
})

vi.mock('../../hooks/usePositionedThoughts', () => ({ default: vi.fn() }))
vi.mock('../TreeNode', () => ({ default: () => null }))

beforeEach(async () => {
  await initStore()
  // JSDOM has no layout. Represent the tree's viewport position as scrolling and its transforms change.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const style = document.documentElement.style
    const elastic = parseFloat(style.getPropertyValue('--layout-tree-elastic-offset')) || 0
    const remainder = parseFloat(style.getPropertyValue('--layout-tree-scroll-remainder')) || 0
    return new DOMRect(0, this.offsetTop - window.scrollY + elastic + remainder, 0, 0)
  })
})
afterEach(async () => {
  // Drain the cancelled frame so Motion can schedule again after Vitest resets the clock for the next test.
  await act(vi.runAllTimersAsync)
  vi.restoreAllMocks()
})

// https://github.com/cybersemics/em/pull/5400#pullrequestreview-6309113414
it.each([
  {
    description: 'skips the initial jump on a sparse upward pan',
    moves: [
      { y: 284, time: 642, scrollY: 1300 },
      { y: 282, time: 680, scrollY: 1302 },
    ],
  },
  {
    description: 'recognizes a slow downward pan once and follows reversals immediately',
    moves: [
      { y: 304, time: 110, scrollY: 1300 },
      { y: 313, time: 144, scrollY: 1300 },
      { y: 319, time: 206, scrollY: 1294 },
      { y: 315, time: 240, scrollY: 1298 },
    ],
  },
  {
    description: 'tracks prompt input without batching small moves into a single step',
    moves: [
      { y: 298, time: 15, scrollY: 1302 },
      { y: 295, time: 31, scrollY: 1305 },
      { y: 292, time: 48, scrollY: 1308 },
      { y: 289, time: 65, scrollY: 1311 },
    ],
  },
])('$description', async ({ moves }) => {
  const originalScrollY = window.scrollY
  Object.assign(window, { scrollY: 1300 })
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(5000)
  vi.spyOn(window, 'scrollTo').mockImplementation(options => {
    Object.assign(window, { scrollY: (options as ScrollToOptions).top })
  })
  const content = document.createElement('div')
  content.id = 'content-wrapper'
  document.body.append(content)
  const ref = { current: content }
  const { unmount } = renderHook(() =>
    useClampScroll({ ref, viewportHeight: 800, visibleTop: 1600, visibleBottom: 2600 }),
  )

  try {
    const start = createEvent.touchStart(content, { touches: [{ clientY: 300 }] })
    Object.defineProperty(start, 'timeStamp', { value: 0 })
    fireEvent(content, start)
    moves.forEach(({ y, time, scrollY }) => {
      const move = createEvent.touchMove(content, { touches: [{ clientY: y }] })
      Object.defineProperty(move, 'timeStamp', { value: time })
      expect(fireEvent(content, move)).toBe(false)
      expect(window.scrollY).toBe(scrollY)
    })

    const end = createEvent.touchEnd(content, { touches: [] })
    Object.defineProperty(end, 'timeStamp', { value: moves[moves.length - 1].time + 100 })
    fireEvent(content, end)
    await act(vi.runAllTimersAsync)
    expect(window.scrollY).toBe(moves[moves.length - 1].scrollY)
  } finally {
    unmount()
    content.remove()
    Object.assign(window, { scrollY: originalScrollY })
  }
})

// https://github.com/cybersemics/em/pull/5400#issuecomment-7640952578
it('disables native panning on unfocused thoughts before a bounded swipe starts', () => {
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(5000)
  const ref = { current: document.createElement('div') }
  const { rerender, unmount } = renderHook(
    (visibleBottom: number) => useClampScroll({ ref, viewportHeight: 800, visibleTop: 0, visibleBottom }),
    { initialProps: 1600 },
  )

  try {
    expect(ref.current.hasAttribute('data-clamp-scroll')).toBe(true)
    rerender(5000)
    expect(ref.current.hasAttribute('data-clamp-scroll')).toBe(false)
    rerender(1600)
    expect(ref.current.hasAttribute('data-clamp-scroll')).toBe(true)
  } finally {
    unmount()
  }
  expect(ref.current.hasAttribute('data-clamp-scroll')).toBe(false)
})

// https://github.com/cybersemics/em/pull/5400#issuecomment-7640952578
it('prevents a competing native fling on thought text but leaves the active editor in charge', () => {
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(5000)
  const content = document.createElement('div')
  content.id = 'content-wrapper'
  const thought = document.createElement('div')
  thought.setAttribute('data-editable', '')
  thought.setAttribute('contenteditable', 'true')
  const text = document.createElement('b')
  thought.append(text)
  content.append(thought)
  document.body.append(content)
  const ref = { current: content }
  const { unmount } = renderHook(() => useClampScroll({ ref, viewportHeight: 800, visibleTop: 0, visibleBottom: 1600 }))

  try {
    fireEvent.touchStart(text, { touches: [{ clientY: 174 }] })
    // A tap can drift without becoming a pan. Cancelling that move also prevents iOS from focusing.
    expect(fireEvent.touchMove(text, { touches: [{ clientY: 181 }] })).toBe(true)
    expect(fireEvent.touchMove(text, { touches: [{ clientY: 240 }] })).toBe(false)
    fireEvent.touchCancel(text, { touches: [] })

    thought.focus()
    expect(document.activeElement).toBe(thought)
    fireEvent.touchStart(text, { touches: [{ clientY: 174 }] })
    expect(fireEvent.touchMove(text, { touches: [{ clientY: 240 }] })).toBe(true)
    fireEvent.touchEnd(text, { touches: [] })
  } finally {
    unmount()
    content.remove()
  }
})

// https://github.com/cybersemics/em/pull/5400#issuecomment-5935316452
it('cancels native panning on the first move of a bounded content swipe', async () => {
  const originalScrollY = window.scrollY
  const originalHeight = window.innerHeight
  Object.assign(window, { innerHeight: 800, scrollY: 960 })
  viewportStore.update({ innerHeight: 800 })
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(5000)
  vi.spyOn(window, 'scrollTo').mockImplementation((options: ScrollToOptions | number, y?: number) => {
    Object.assign(window, { scrollY: typeof options === 'object' ? options.top : y })
  })
  vi.mocked(usePositionedThoughts).mockReturnValue({
    treeThoughtsPositioned: [
      { key: 'visible', y: 1600, x: 0, height: 1000, autofocus: 'show' } as TreeThoughtPositioned,
    ],
    indentCursorAncestorTables: 0,
    hoverArrowVisibility: null,
  })
  const content = document.createElement('div')
  content.id = 'content-wrapper'
  document.body.append(content)
  const { container, unmount } = render(createElement(Provider, { store, children: createElement(LayoutTree) }), {
    container: content,
  })
  const tree = container.firstElementChild as HTMLElement

  try {
    fireEvent.touchStart(tree, { touches: [{ clientY: 100 }] })
    vi.advanceTimersByTime(16)
    expect(fireEvent.touchMove(tree, { touches: [{ clientY: 140 }] })).toBe(false)
    expect(window.scrollY).toBe(960)
    expect(parseFloat(document.documentElement.style.getPropertyValue('--layout-tree-elastic-offset'))).toBeGreaterThan(
      10,
    )

    fireEvent.touchEnd(tree, { touches: [] })
    await act(() => vi.advanceTimersByTimeAsync(2000))
    expect(window.scrollY).toBe(960)
    expect(document.documentElement.style.getPropertyValue('--layout-tree-elastic-offset')).toBe('0px')
  } finally {
    unmount()
    content.remove()
    Object.assign(window, { innerHeight: originalHeight, scrollY: originalScrollY })
  }
})

it('keeps native momentum through a measurement update before reaching the opposite boundary', () => {
  const originalScrollY = window.scrollY
  const originalHeight = window.innerHeight
  Object.assign(window, { innerHeight: 800, scrollY: 1100 })
  viewportStore.update({ innerHeight: 800 })
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(5000)
  vi.spyOn(window, 'scrollTo').mockImplementation((options: ScrollToOptions | number, y?: number) => {
    Object.assign(window, { scrollY: typeof options === 'object' ? options.top : y })
  })

  const thought = { key: 'visible', y: 1600, x: 0, height: 1000, autofocus: 'show' } as TreeThoughtPositioned
  vi.mocked(usePositionedThoughts).mockReturnValue({
    treeThoughtsPositioned: [thought],
    indentCursorAncestorTables: 0,
    hoverArrowVisibility: null,
  })
  const { rerender, unmount } = render(createElement(Provider, { store, children: createElement(LayoutTree) }))

  try {
    fireEvent.touchStart(window, { touches: [{ clientY: 100 }] })
    vi.advanceTimersByTime(16)
    fireEvent.touchMove(window, { touches: [{ clientY: 140 }] })
    Object.assign(window, { scrollY: 1060 })
    fireEvent.scroll(window)
    fireEvent.touchEnd(window, { touches: [] })

    vi.mocked(usePositionedThoughts).mockReturnValue({
      treeThoughtsPositioned: [{ ...thought, height: 1010 }],
      indentCursorAncestorTables: 0,
      hoverArrowVisibility: null,
    })
    rerender(createElement(Provider, { store, children: createElement(LayoutTree) }))
    vi.advanceTimersByTime(16)
    Object.assign(window, { scrollY: 940 })
    fireEvent.scroll(window)

    // The unchanged upper boundary is 1600 - 0.8 * 800 = 960. The incoming 20px overshoot must enter a spring.
    expect(window.scrollY).toBe(960)
    expect(document.documentElement.style.getPropertyValue('--layout-tree-elastic-offset')).toBe('20px')
  } finally {
    unmount()
    Object.assign(window, { innerHeight: originalHeight, scrollY: originalScrollY })
  }
})

it('keeps synthesized momentum through a measurement update after reversing an interrupted stretch', async () => {
  const originalScrollY = window.scrollY
  const originalHeight = window.innerHeight
  Object.assign(window, { innerHeight: 800, scrollY: 960 })
  viewportStore.update({ innerHeight: 800 })
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(5000)
  vi.spyOn(window, 'scrollTo').mockImplementation((options: ScrollToOptions | number, y?: number) => {
    Object.assign(window, { scrollY: typeof options === 'object' ? options.top : y })
  })

  const thought = { key: 'visible', y: 1600, x: 0, height: 1000, autofocus: 'show' } as TreeThoughtPositioned
  vi.mocked(usePositionedThoughts).mockReturnValue({
    treeThoughtsPositioned: [thought],
    indentCursorAncestorTables: 0,
    hoverArrowVisibility: null,
  })
  const { rerender, unmount } = render(createElement(Provider, { store, children: createElement(LayoutTree) }))

  try {
    // Drag past the upper boundary, release, then interrupt its spring without advancing it.
    fireEvent.touchStart(window, { touches: [{ clientY: 100 }] })
    vi.advanceTimersByTime(16)
    fireEvent.touchMove(window, { touches: [{ clientY: 140 }] })
    Object.assign(window, { scrollY: 920 })
    fireEvent.scroll(window)
    fireEvent.touchEnd(window, { touches: [] })
    expect(window.scrollY).toBe(960)
    expect(parseFloat(document.documentElement.style.getPropertyValue('--layout-tree-elastic-offset'))).toBeGreaterThan(
      20,
    )

    fireEvent.touchStart(window, { touches: [{ clientY: 140 }] })
    vi.advanceTimersByTime(16)
    fireEvent.touchMove(window, { touches: [{ clientY: 40 }] })
    Object.assign(window, { scrollY: 1060 })
    fireEvent.scroll(window)
    fireEvent.touchEnd(window, { touches: [] })
    const releasedScrollY = window.scrollY
    expect(releasedScrollY).toBe(1020)

    vi.mocked(usePositionedThoughts).mockReturnValue({
      treeThoughtsPositioned: [{ ...thought, height: 1010 }],
      indentCursorAncestorTables: 0,
      hoverArrowVisibility: null,
    })
    rerender(createElement(Provider, { store, children: createElement(LayoutTree) }))
    await act(() => vi.advanceTimersByTimeAsync(100))

    expect(window.scrollY).toBeGreaterThan(releasedScrollY + 100)

    // A nearer, newly measured lower boundary must receive the coast without discarding its spring.
    vi.mocked(usePositionedThoughts).mockReturnValue({
      treeThoughtsPositioned: [{ ...thought, height: 200 }],
      indentCursorAncestorTables: 0,
      hoverArrowVisibility: null,
    })
    rerender(createElement(Provider, { store, children: createElement(LayoutTree) }))
    await act(() => vi.advanceTimersByTimeAsync(100))
    expect(window.scrollY).toBe(1640)
    expect(parseFloat(document.documentElement.style.getPropertyValue('--layout-tree-elastic-offset'))).toBeLessThan(0)
    await act(() => vi.advanceTimersByTimeAsync(2000))
    expect(document.documentElement.style.getPropertyValue('--layout-tree-elastic-offset')).toBe('0px')
  } finally {
    unmount()
    Object.assign(window, { innerHeight: originalHeight, scrollY: originalScrollY })
  }
})

// https://github.com/cybersemics/em/pull/5400#issuecomment-6132884199
it.each([
  {
    description: 'preserves release velocity when the last touchmove is delivered late',
    moves: [
      { y: 280, time: 20, delivered: 20 },
      { y: 260, time: 40, delivered: 40 },
      { y: 240, time: 60, delivered: 100 },
    ],
    releaseTime: 64,
    releaseDelivered: 104,
    minimumTravel: 75,
    maximumTravel: 110,
  },
  {
    description: 'preserves the latest velocity when the finger accelerates before release',
    moves: [
      { y: 292, time: 20, delivered: 20 },
      { y: 278, time: 40, delivered: 40 },
      { y: 258, time: 60, delivered: 60 },
    ],
    releaseTime: 64,
    releaseDelivered: 64,
    minimumTravel: 90,
    maximumTravel: 110,
  },
  {
    description: 'slows momentum when the finger decelerates before release',
    moves: [
      { y: 280, time: 20, delivered: 20 },
      { y: 266, time: 40, delivered: 40 },
      { y: 258, time: 60, delivered: 60 },
    ],
    releaseTime: 64,
    releaseDelivered: 64,
    minimumTravel: 15,
    maximumTravel: 30,
  },
  {
    description: 'preserves release velocity when touchend is delivered late',
    moves: [
      { y: 280, time: 20, delivered: 20 },
      { y: 260, time: 40, delivered: 40 },
      { y: 240, time: 60, delivered: 60 },
    ],
    releaseTime: 64,
    releaseDelivered: 160,
    minimumTravel: 75,
    maximumTravel: 110,
  },
  {
    description: 'preserves recent release velocity through a brief pause before lifting',
    moves: [
      { y: 280, time: 20, delivered: 20 },
      { y: 260, time: 40, delivered: 40 },
      { y: 240, time: 60, delivered: 60 },
    ],
    releaseTime: 124,
    releaseDelivered: 124,
    minimumTravel: 75,
    maximumTravel: 110,
  },
  {
    description: 'stops momentum when the finger pauses before release',
    moves: [
      { y: 280, time: 20, delivered: 20 },
      { y: 260, time: 40, delivered: 40 },
      { y: 240, time: 60, delivered: 60 },
    ],
    releaseTime: 180,
    releaseDelivered: 180,
    minimumTravel: -1,
    maximumTravel: 1,
  },
  {
    description: 'does not reuse stale movement after a stationary touchmove',
    moves: [
      { y: 280, time: 20, delivered: 20 },
      { y: 260, time: 40, delivered: 40 },
      { y: 240, time: 60, delivered: 60 },
      { y: 240, time: 120, delivered: 120 },
    ],
    releaseTime: 144,
    releaseDelivered: 144,
    minimumTravel: -1,
    maximumTravel: 1,
  },
  {
    description: 'holds the release position when the finger slows and shifts back slightly at lift',
    moves: [
      { y: 260, time: 20, delivered: 20 },
      { y: 250, time: 40, delivered: 40 },
      { y: 249, time: 60, delivered: 60 },
      { y: 255, time: 76, delivered: 76 },
    ],
    releaseTime: 80,
    releaseDelivered: 80,
    minimumTravel: -1,
    maximumTravel: 1,
  },
  {
    description: 'follows the latest direction when a fast drag reverses before release',
    moves: [
      { y: 260, time: 20, delivered: 20 },
      { y: 220, time: 40, delivered: 40 },
      { y: 230, time: 60, delivered: 100 },
    ],
    releaseTime: 64,
    releaseDelivered: 104,
    minimumTravel: -60,
    maximumTravel: -30,
  },
])('$description', async ({ moves, releaseTime, releaseDelivered, minimumTravel, maximumTravel }) => {
  const originalScrollY = window.scrollY
  const originalHeight = window.innerHeight
  Object.assign(window, { innerHeight: 800, scrollY: 1300 })
  viewportStore.update({ innerHeight: 800 })
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(5000)
  vi.spyOn(window, 'scrollTo').mockImplementation((options: ScrollToOptions | number, y?: number) => {
    Object.assign(window, { scrollY: typeof options === 'object' ? options.top : y })
  })
  vi.mocked(usePositionedThoughts).mockReturnValue({
    treeThoughtsPositioned: [
      { key: 'visible', y: 1600, x: 0, height: 1000, autofocus: 'show' } as TreeThoughtPositioned,
    ],
    indentCursorAncestorTables: 0,
    hoverArrowVisibility: null,
  })
  const content = document.createElement('div')
  content.id = 'content-wrapper'
  document.body.append(content)
  const { container, unmount } = render(createElement(Provider, { store, children: createElement(LayoutTree) }), {
    container: content,
  })
  const tree = container.firstElementChild as HTMLElement

  try {
    const start = createEvent.touchStart(tree, { touches: [{ clientY: 300 }] })
    Object.defineProperty(start, 'timeStamp', { value: 0 })
    fireEvent(tree, start)
    moves.forEach(({ y, time, delivered }, index) => {
      vi.advanceTimersByTime(delivered - (moves[index - 1]?.delivered ?? 0))
      const move = createEvent.touchMove(tree, { touches: [{ clientY: y }] })
      Object.defineProperty(move, 'timeStamp', { value: time })
      fireEvent(tree, move)
    })
    vi.advanceTimersByTime(releaseDelivered - moves[moves.length - 1].delivered)
    const end = createEvent.touchEnd(tree, { touches: [] })
    Object.defineProperty(end, 'timeStamp', { value: releaseTime })
    fireEvent(tree, end)
    const releasedScrollY = window.scrollY

    await act(() => vi.advanceTimersByTimeAsync(100))
    const travel = window.scrollY - releasedScrollY
    expect(travel).toBeGreaterThan(minimumTravel)
    expect(travel).toBeLessThan(maximumTravel)
  } finally {
    unmount()
    content.remove()
    Object.assign(window, { innerHeight: originalHeight, scrollY: originalScrollY })
  }
})

it('keeps a boundary return through a measurement update when the boundary is between pixels', async () => {
  const originalScrollY = window.scrollY
  const originalHeight = window.innerHeight
  Object.assign(window, { innerHeight: 800, scrollY: 960 })
  viewportStore.update({ innerHeight: 800 })
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(5000)
  vi.spyOn(window, 'scrollTo').mockImplementation((options: ScrollToOptions | number, y?: number) => {
    Object.assign(window, { scrollY: typeof options === 'object' ? options.top : y })
  })
  const thought = { key: 'visible', y: 1600.25, x: 0, height: 1000, autofocus: 'show' } as TreeThoughtPositioned
  vi.mocked(usePositionedThoughts).mockReturnValue({
    treeThoughtsPositioned: [thought],
    indentCursorAncestorTables: 0,
    hoverArrowVisibility: null,
  })
  const content = document.createElement('div')
  content.id = 'content-wrapper'
  document.body.append(content)
  const { container, rerender, unmount } = render(
    createElement(Provider, { store, children: createElement(LayoutTree) }),
    { container: content },
  )
  const tree = container.firstElementChild as HTMLElement

  try {
    fireEvent.touchStart(tree, { touches: [{ clientY: 100 }] })
    vi.advanceTimersByTime(16)
    fireEvent.touchMove(tree, { touches: [{ clientY: 140 }] })
    fireEvent.touchEnd(tree, { touches: [] })

    vi.mocked(usePositionedThoughts).mockReturnValue({
      treeThoughtsPositioned: [{ ...thought, height: 1001 }],
      indentCursorAncestorTables: 0,
      hoverArrowVisibility: null,
    })
    rerender(createElement(Provider, { store, children: createElement(LayoutTree) }))

    expect(parseFloat(document.documentElement.style.getPropertyValue('--layout-tree-elastic-offset'))).toBeGreaterThan(
      10,
    )
    await act(() => vi.advanceTimersByTimeAsync(2000))
    expect(document.documentElement.style.getPropertyValue('--layout-tree-elastic-offset')).toBe('0px')
  } finally {
    unmount()
    content.remove()
    Object.assign(window, { innerHeight: originalHeight, scrollY: originalScrollY })
  }
})

// https://github.com/cybersemics/em/pull/5400#issuecomment-6277201205
it.each([
  { delivery: 'touchmove', lastMoveY: 258.25, releasedScrollY: 1341 },
  { delivery: 'touchend', lastMoveY: 260.25, releasedScrollY: 1339 },
])('stops a settled drag despite a small release movement in $delivery', async ({ lastMoveY, releasedScrollY }) => {
  const originalScrollY = window.scrollY
  const originalHeight = window.innerHeight
  Object.assign(window, { innerHeight: 800, scrollY: 1300 })
  viewportStore.update({ innerHeight: 800 })
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(5000)
  vi.spyOn(window, 'scrollTo').mockImplementation((options: ScrollToOptions | number, y?: number) => {
    Object.assign(window, { scrollY: typeof options === 'object' ? options.top : y })
  })
  vi.mocked(usePositionedThoughts).mockReturnValue({
    treeThoughtsPositioned: [
      { key: 'visible', y: 1600, x: 0, height: 1000, autofocus: 'show' } as TreeThoughtPositioned,
    ],
    indentCursorAncestorTables: 0,
    hoverArrowVisibility: null,
  })
  const content = document.createElement('div')
  content.id = 'content-wrapper'
  document.body.append(content)
  const { container, unmount } = render(createElement(Provider, { store, children: createElement(LayoutTree) }), {
    container: content,
  })
  const tree = container.firstElementChild as HTMLElement

  try {
    const start = createEvent.touchStart(tree, { touches: [{ clientY: 300 }] })
    Object.defineProperty(start, 'timeStamp', { value: 0 })
    fireEvent(tree, start)
    const moves = [
      { y: 280, time: 20 },
      { y: 260.25, time: 40 },
      { y: 260.25, time: 60 },
      { y: 260.25, time: 80 },
      { y: 260.25, time: 100 },
      { y: lastMoveY, time: 110 },
    ]
    moves.forEach(({ y, time }, index) => {
      vi.advanceTimersByTime(time - (moves[index - 1]?.time ?? 0))
      const move = createEvent.touchMove(tree, { touches: [{ clientY: y }] })
      Object.defineProperty(move, 'timeStamp', { value: time })
      fireEvent(tree, move)
    })
    expect(window.scrollY).toBe(releasedScrollY)
    expect(document.documentElement.style.getPropertyValue('--layout-tree-scroll-remainder')).toBe('-0.75px')

    vi.advanceTimersByTime(10)
    const end = createEvent.touchEnd(tree, { touches: [], changedTouches: [{ clientY: 258.25 }] })
    Object.defineProperty(end, 'timeStamp', { value: 120 })
    fireEvent(tree, end)
    await act(() => vi.advanceTimersByTimeAsync(2000))

    expect(window.scrollY).toBe(releasedScrollY)
    expect(document.documentElement.style.getPropertyValue('--layout-tree-scroll-remainder')).toBe('-0.75px')
  } finally {
    unmount()
    content.remove()
    Object.assign(window, { innerHeight: originalHeight, scrollY: originalScrollY })
  }
})

// https://github.com/cybersemics/em/issues/6645
it('measures the top of the tree from the top of the document, including the safe-area inset that rotation removes', () => {
  // The app is padded by the safe-area inset outside the tree's own offset parent. JSDOM has no layout, so lay out only
  // the two elements that hold an offset.
  const app = document.createElement('div')
  document.body.append(app)
  let safeAreaTop = 47
  vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (this: HTMLElement) {
    return this === app ? document.body : this.parentElement === app ? app : null
  })
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
    return this === app ? safeAreaTop : this.parentElement === app ? 88 : 0
  })
  vi.mocked(usePositionedThoughts).mockReturnValue({
    treeThoughtsPositioned: [],
    indentCursorAncestorTables: 0,
    hoverArrowVisibility: null,
  })
  const { unmount } = render(createElement(Provider, { store, children: createElement(LayoutTree) }), {
    container: app,
  })

  try {
    expect(viewportStore.getState().layoutTreeTop).toBe(135)

    safeAreaTop = 0
    act(() => viewportStore.update({ innerHeight: 390 }))

    expect(viewportStore.getState().layoutTreeTop).toBe(88)
  } finally {
    unmount()
    app.remove()
  }
})
