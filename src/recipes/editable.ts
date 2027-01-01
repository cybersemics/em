import { defineRecipe } from '@pandacss/dev'

const editableRecipe = defineRecipe({
  className: 'editable',
  description: 'editable styles',
  base: {
    paddingTop: 'editablePaddingTop',
    /* Add some padding-right for increased click area. */
    paddingRight: '1em',
    paddingBottom: 'editablePaddingBottom',
    /* Add some padding-left otherwise caret is invisible on empty elements. */
    paddingLeft: '0.333em',
    boxSizing: 'border-box',
    // Adjust the space between the bullet and the text with margin-left. When font size is greater than 18px, the space will be increased. When the font size is less than 18th, the space will be decreased.
    // The margin-right must offset margin-left to ensure that urls are not incorrectly ellipsized on smaller font sizes. This is because text-overflow: 'ellipsis' applied to the ThoughtAnnotation does not account for the negative margin of the child.
    margin: '-0.5px calc(18px - 1em) 0.5px calc(1em - 18px)',
    /* create stacking order to position above thought-annotation so that function background color does not mask thought */
    position: 'relative',
    wordBreak: 'break-word' /* breaks urls; backwards-compatible with regular text unlike break-all */,
    // Re-enable text selection that was disabled on the LayoutTree.
    // https://github.com/cybersemics/em/pull/2962
    userSelect: 'text',
    // Chrome Android's swipe-to-move-cursor activates on a horizontal scroll gesture that begins on an editable, and
    // then drags the caret of whichever thought is focused — even a different one — raising the magnifier. em never
    // pans horizontally (the thoughtspace is overflow: hidden), so disallowing horizontal panning here costs nothing
    // and stops the browser from generating that gesture. Gestures are unaffected, as they are driven by raw touch
    // events rather than browser-recognized pans.
    touchAction: 'pan-y',
    // Let useClampScroll handle the pan without cancelling small tap movements or native caret drags.
    '[data-clamp-scroll] &[contenteditable]:not(:focus)': { touchAction: 'none' },
  },
  variants: {
    /**
     * A note's text sits tight beneath its thought, without the vertical spacing of a thought's text. The thought
     * annotation that lays out a copy of the note's text takes the same spacing, since VirtualThought measures the taller
     * of the two, and the row would otherwise be 7px too tall.
     */
    note: {
      true: {
        margin: 0,
        paddingTop: 0,
        paddingBottom: 0,
      },
    },
  },
  // Callers pass note at runtime, which Panda cannot extract, so generate every variant.
  staticCss: ['*'],
})

export default editableRecipe
