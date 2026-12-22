import { useSelector } from 'react-redux'
import { DEFAULT_FONT_SIZE } from '../constants'

/** Converts rem to pixels using the user's font size. */
const useRemAsPx = (
  rem: number,
  {
    shrink = true,
  }: {
    /**
     * Allow the result to shrink with the app font size. Defaults to true.
     * Set to false to use at least the default font size before multiplying by rem.
     * For example, 0.875rem then returns 14px at size 13 and 17.5px at size 20.
     */
    shrink?: boolean
  } = {},
): number => {
  const fontSize = useSelector(state => state.fontSize)
  return rem * (shrink ? fontSize : Math.max(fontSize, DEFAULT_FONT_SIZE))
}

export default useRemAsPx
