/** Easings of the bottom sheets that slide up like a keyboard: the Command Center and the Redo chooser. */
const sheetEasing = {
  /** Close to MUI easeOut, but with a 20% head start to catch up with the finger. Otherwise it feels sluggish. The animation can't start until touchend, so we can't afford to smoothly animate from 0. */
  open: [0.1, 0.2, 0.2, 1],
  /** MUI sharp — matches the close curve used by SwipeableDrawer. Slow first frame avoids a large initial gap. */
  close: [0.4, 0, 0.6, 1],
} as const

export default sheetEasing
