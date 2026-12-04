import { useCallback, useEffect, useRef } from 'react'

/**
 * Calls the callback once the delay has passed.
 */
const useTimeout = (callback: () => void, delay: number | null | undefined) => {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clear = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const start = useCallback(() => {
    if (!delay) return
    clear()
    timerRef.current = setTimeout(callback, delay)
  }, [delay, callback, clear])

  useEffect(() => {
    start()
    return clear
  }, [start, clear])

  return { start, clear }
}

export default useTimeout
