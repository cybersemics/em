import reactMinistore from './react-ministore'

/** The hash (hashPath) of the thought whose literal note is being hovered by a drag that can drop there, or null. A note is a row of its own, but a drop on it is a drop on the thought it belongs to, as on main, where the note is drawn inside that thought's row, so that thought draws the drop hover (#5491). A hash rather than the path, since a ministore merges an object or array it is updated with. */
const noteDropHoverStore = reactMinistore<string | null>(null)

export default noteDropHoverStore
