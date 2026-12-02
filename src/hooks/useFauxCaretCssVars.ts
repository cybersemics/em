import { useState } from 'react'
import { useSelector } from 'react-redux'
import FauxCaretType from '../@types/FauxCaretType'
import Path from '../@types/Path'
import { isSafari, isTouch } from '../browser'
import { isEndOfElementNode, isStartOfElementNode } from '../device/selection'
import noteOwner from '../selectors/noteOwner'
import editingValueStore from '../stores/editingValueStore'
import equalPath from '../util/equalPath'
import parentOf from '../util/parentOf'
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
  // A path-based or inherited note is rendered by the Note component within the thought it belongs to, so the caret in
  // it is shown by this thought's node. Its cursor is [thought, =note]. A literal note, whose cursor is
  // [thought, =note, text], is a thought with a node of its own and shows the faux caret of a thought there.
  const isCaretInNoteComponent = useSelector(
    state => !!state.cursor && !!noteOwner(state, state.cursor) && equalPath(parentOf(state.cursor), path),
  )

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

      if (editing && (isCursor || isCaretInNoteComponent)) {
        if (isCaretInNoteComponent) {
          setFauxCaretType(isStartOfElementNode() ? 'noteStart' : isEndOfElementNode() ? 'noteEnd' : 'none')
        } else {
          setFauxCaretType(isStartOfElementNode() ? 'thoughtStart' : isEndOfElementNode() ? 'thoughtEnd' : 'none')
        }
      } else {
        setFauxCaretType('none')
      }
    },
    /* Changes to fadeThoughtElement and isTableCol1 can trigger the hideCaret animation to update, even though they are not directly used in calculating the caret type. */ [
      editing,
      fadeThoughtElement,
      isCursor,
      isTableCol1,
      isCaretInNoteComponent,
      path,
    ],
  )

  return {
    styles: {
      '--faux-caret-line-start-opacity': fauxCaretType === 'thoughtStart' ? undefined : 0,
      '--faux-caret-line-end-opacity': fauxCaretType === 'thoughtEnd' ? undefined : 0,
      '--faux-caret-note-line-start-opacity': fauxCaretType === 'noteStart' ? undefined : 0,
      '--faux-caret-note-line-end-opacity': fauxCaretType === 'noteEnd' ? undefined : 0,
    },
    hide: isTouch && isSafari() ? () => setFauxCaretType('none') : undefined,
  }
}

export default useFauxCaretNodeProvider
