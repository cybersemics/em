import { useSelector } from 'react-redux'
import LazyEnv from '../@types/LazyEnv'
import Path from '../@types/Path'
import SimplePath from '../@types/SimplePath'
import Thought from '../@types/Thought'
import ThoughtId from '../@types/ThoughtId'
import { GLOBAL_STYLE_ENV } from '../constants'
import attribute from '../selectors/attribute'
import attributeEquals from '../selectors/attributeEquals'
import findDescendant from '../selectors/findDescendant'
import findFirstEnvContextWithZoom from '../selectors/findFirstEnvContextWithZoom'
import { getAllChildrenAsThoughts } from '../selectors/getChildren'
import getThoughtById from '../selectors/getThoughtById'
import isMulticursorPath from '../selectors/isMulticursorPath'
import noteOwner from '../selectors/noteOwner'
import rootedParentOf from '../selectors/rootedParentOf'
import simplifyPath from '../selectors/simplifyPath'
import thoughtCursor from '../selectors/thoughtCursor'
import equalPath from '../util/equalPath'
import head from '../util/head'
import stripTags from '../util/stripTags'

/** Gets a globally defined bullet. */
const getGlobalBullet = (key: string) => GLOBAL_STYLE_ENV[key as keyof typeof GLOBAL_STYLE_ENV]?.bullet

/** A hook that returns true if the bullet should be hidden based on the =bullet attribute and table view. A note has no bullet of its own, so for a note it returns whether the bullet of the thought it belongs to is hidden, which places the note's text beneath its thought's text. */
const useHideBullet = ({
  children: childrenOfNode,
  env,
  hideBulletProp,
  isEditing: isEditingNode,
  owner: ownerProp,
  path: pathOfNode,
  simplePath: simplePathOfNode,
  isInContextView,
  thoughtId: thoughtIdOfNode,
}: {
  children: Thought[]
  env: LazyEnv | undefined
  hideBulletProp: boolean | undefined
  isEditing: boolean
  /** The thought a note belongs to, or null if the path is not rendered as a note. Read from the state if omitted. */
  owner?: Path | null
  path: Path
  simplePath: SimplePath
  isInContextView: boolean
  thoughtId: ThoughtId
}) => {
  const hideBullet = useSelector(state => {
    const owner = ownerProp === undefined ? noteOwner(state, pathOfNode) : ownerProp
    const path = owner ?? pathOfNode
    const simplePath = owner ? simplifyPath(state, owner) : simplePathOfNode
    const thoughtId = owner ? head(owner) : thoughtIdOfNode
    const children = owner ? getAllChildrenAsThoughts(state, thoughtId) : childrenOfNode
    const isEditing = owner ? equalPath(thoughtCursor(state), owner) : isEditingNode
    const thought = getThoughtById(state, thoughtId)
    // bullet may be set from =children or =grandchildren and passed as a prop
    if (hideBulletProp) return true
    if (!thought) return false

    /** Returns true if the bullet should be hidden. */
    const hideBullet = () =>
      thought.value !== '=grandchildren' && attributeEquals(state, head(simplePath), '=bullet', 'None')

    /** Returns true if the bullet should be hidden because the thought value is an ellipsis. */
    const hideBulletEllipsis = () => {
      const valuePlainText = stripTags(thought.value)
      const isEllipsis = valuePlainText === '...' || valuePlainText === '…'
      return isEllipsis && !findDescendant(state, head(simplePath), '=bullet')
    }

    /** Returns true if the bullet should be hidden because it is in table column 1 and is neither the cursor nor a multicursor. The selection is indicated by the bullet, so hiding it would make the selection invisible. */
    const hideBulletTable = () => {
      return (
        !isInContextView &&
        // With the caret in a note, the bullet of the thought it belongs to is shown, as for the cursor.
        !equalPath(simplePath, thoughtCursor(state)) &&
        !isMulticursorPath(state, path) &&
        attributeEquals(state, head(rootedParentOf(state, simplePath)), '=view', 'Table')
      )
    }

    /** Returns true if the bullet should be hidden if zoomed. */
    const hideBulletZoom = (): boolean => {
      if (!isEditing) return false
      const childEnvZoomId = findFirstEnvContextWithZoom(state, { id: thought.id, env: env || {} })
      const zoomId = findDescendant(state, head(simplePath), ['=focus', 'Zoom'])
      return (
        attributeEquals(state, zoomId, '=bullet', 'None') || attributeEquals(state, childEnvZoomId, '=bullet', 'None')
      )
    }

    /** Load =bullet from child expressions that are found in the environment. */
    const hideBulletEnv = () => {
      const bulletEnv = children
        .filter(
          child =>
            child.value in GLOBAL_STYLE_ENV ||
            // children that have an entry in the environment
            (child.value in { ...env } &&
              // do not apply to =let itself i.e. =let/x/=style should not apply to =let
              child.id !== env![child.value]),
        )
        .map(child =>
          child.value in { ...env } ? attribute(state, env![child.value], '=bullet') : getGlobalBullet(child.value),
        )
      return bulletEnv.some(envChildBullet => envChildBullet === 'None')
    }

    return hideBullet() || hideBulletEllipsis() || hideBulletTable() || hideBulletZoom() || hideBulletEnv()
  })

  return hideBullet
}

export default useHideBullet
