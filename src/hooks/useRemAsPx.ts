import { useSelector } from 'react-redux'

/** Converts rem to a pixel count for numeric size props and layout calculations. AppComponent sets 1rem to the user's font size. */
const useRemAsPx = (rem: number): number => useSelector(state => state.fontSize) * rem

export default useRemAsPx
