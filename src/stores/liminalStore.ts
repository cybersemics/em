import reactMinistore from './react-ministore'

/** How the Liminal UI's lights are drawn. */
const liminalStore = reactMinistore<{
  /** Which renderer light groups use. WebGL, unless WebGL 2 is missing or its context is lost. */
  renderer: 'css' | 'webgl'
}>({ renderer: 'webgl' })

export default liminalStore
