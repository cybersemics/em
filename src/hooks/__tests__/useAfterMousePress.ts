import { fireEvent, renderHook } from '@testing-library/react'
import useAfterMousePress from '../useAfterMousePress'

// https://github.com/cybersemics/em/issues/6504
describe('useAfterMousePress', () => {
  it('runs the callback at once when no mouse press is in progress', () => {
    const { result } = renderHook(() => useAfterMousePress(true))
    const callback = vi.fn()

    result.current(callback)

    expect(callback).toHaveBeenCalledOnce()
  })

  it('runs the callback when a press in progress ends as a click', () => {
    const { result } = renderHook(() => useAfterMousePress(true))
    const callback = vi.fn()

    fireEvent.mouseDown(document.body)
    result.current(callback)
    expect(callback).not.toHaveBeenCalled()

    fireEvent.mouseUp(document.body)
    expect(callback).toHaveBeenCalledOnce()
  })

  it('runs the callback when a press in progress ends as a drag', () => {
    const { result } = renderHook(() => useAfterMousePress(true))
    const callback = vi.fn()

    fireEvent.mouseDown(document.body)
    result.current(callback)
    expect(callback).not.toHaveBeenCalled()

    // A drag ends with dragend and no mouseup.
    fireEvent.dragEnd(document.body)
    expect(callback).toHaveBeenCalledOnce()

    fireEvent.mouseUp(document.body)
    expect(callback).toHaveBeenCalledOnce()
  })

  it('does not wait for a press that started while it was disabled', () => {
    const { result } = renderHook(() => useAfterMousePress(false))
    const callback = vi.fn()

    fireEvent.mouseDown(document.body)
    result.current(callback)

    expect(callback).toHaveBeenCalledOnce()
  })
})
