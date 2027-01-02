import { renderHook } from '@testing-library/react'
import { act } from 'react'
import useTimeout from '../useTimeout'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

it('calls the callback once the delay has passed', () => {
  const callback = vi.fn()
  renderHook(() => useTimeout(callback, 1000))

  act(() => vi.advanceTimersByTime(999))
  expect(callback).not.toHaveBeenCalled()
  act(() => vi.advanceTimersByTime(1))
  expect(callback).toHaveBeenCalledOnce()
})

it('does not call the callback while cleared, and counts the whole delay again once started', () => {
  const callback = vi.fn()
  const { result } = renderHook(() => useTimeout(callback, 1000))

  act(() => vi.advanceTimersByTime(500))
  act(() => result.current.clear())
  act(() => vi.advanceTimersByTime(2000))
  expect(callback).not.toHaveBeenCalled()

  act(() => result.current.start())
  act(() => vi.advanceTimersByTime(999))
  expect(callback).not.toHaveBeenCalled()
  act(() => vi.advanceTimersByTime(1))
  expect(callback).toHaveBeenCalledOnce()
})

it('schedules nothing without a delay', () => {
  const callback = vi.fn()
  const { result } = renderHook(() => useTimeout(callback, null))

  act(() => result.current.start())
  act(() => vi.runAllTimers())
  expect(callback).not.toHaveBeenCalled()
})

it('does not call the callback after unmounting', () => {
  const callback = vi.fn()
  const { unmount } = renderHook(() => useTimeout(callback, 1000))

  unmount()
  act(() => vi.runAllTimers())
  expect(callback).not.toHaveBeenCalled()
})
