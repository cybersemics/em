import { useState } from 'react'
import FauxCaretType from '../@types/FauxCaretType'
import Path from '../@types/Path'
import { isSafari, isTouch } from '../browser'
import { isEndOfElementNode, isStartOfElementNode } from '../device/selection'
import editingValueStore from '../stores/editingValueStore'
import useLayoutAnimationFrameEffect from './useLayoutAnimationFrameEffect'

/** Returns CSS variables that will suppress faux carets at the start or end of thoughts or notes.
 * */
const useFauxCaretNodeProvider = ({
  editing,
  fadeThoughtElement,
  isCursor,
  isTableCol1,
  path,
}: {
  editing: boolean | null
  /* Undo followed by redo causes the component to re-mount with the same prop values, but fadeThoughRef is re-created and will trigger an update. */
  fadeThoughtElement: HTMLDivElement | null
  isCursor: boolean
  isTableCol1: boolean
  path: Path
}) => {
  const [fauxCaretType, setFauxCaretType] = useState<FauxCaretType>('none')

  // Hide the faux caret when typing occurs.
  editingValueStore.useEffect(() => {
    if (isTouch && isSafari()) {
      setFauxCaretType('none')
    }
  })

  // If the thought isCursor and keyboard is open, position the faux cursor at the point where the
  // selection is created.
  // The selection ranges aren't updated until the end of the frame when the thought is focused.
  useLayoutAnimationFrameEffect(
    () => {
      if (!isTouch || !isSafari()) return

      if (editing && isCursor) {
        setFauxCaretType(isStartOfElementNode() ? 'thoughtStart' : isEndOfElementNode() ? 'thoughtEnd' : 'none')
      } else {
        setFauxCaretType('none')
      }
    },
    /* Changes to fadeThoughtElement and isTableCol1 can trigger the hideCaret animation to update, even though they are not directly used in calculating the caret type. */ [
      editing,
      fadeThoughtElement,
      isCursor,
      isTableCol1,
      path,
    ],
  )

  return {
    styles: {
      '--faux-caret-line-start-opacity': fauxCaretType === 'thoughtStart' ? undefined : 0,
      '--faux-caret-line-end-opacity': fauxCaretType === 'thoughtEnd' ? undefined : 0,
    },
    hide: isTouch && isSafari() ? () => setFauxCaretType('none') : undefined,
  }
}

export default useFauxCaretNodeProvider
