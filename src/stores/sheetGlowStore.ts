import reactMinistore from './react-ministore'

/** The number of bottom sheets whose glow is on screen, including one that is still fading out as its sheet closes. The glow covers the whole screen. Set by SheetFalloff. */
const sheetGlowStore = reactMinistore(0)

export default sheetGlowStore
