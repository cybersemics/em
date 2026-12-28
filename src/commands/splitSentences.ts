import _ from 'lodash'
import Command from '../@types/Command'
import { alertActionCreator as alert } from '../actions/alert'
import { splitSentencesActionCreator as splitSentences } from '../actions/splitSentences'
import SplitSentencesIcon from '../components/icons/SplitSentencesIcon'
import editRestriction from '../selectors/editRestriction'
import hasMulticursor from '../selectors/hasMulticursor'
import selectionOffsets from '../selectors/selectionOffsets'
import ellipsize from '../util/ellipsize'
import head from '../util/head'
import headValue from '../util/headValue'
import splitSentence from '../util/splitSentence'

const splitSentencesCommand = {
  id: 'splitSentences',
  label: 'Split Sentences' as const,
  systemMenu: 'Edit',
  description: 'Splits multiple sentences in a single thought into separate thoughts.',
  keyboard: { key: 's', meta: true, shift: true },
  gesture: 'dlr',
  multicursor: true,
  svg: SplitSentencesIcon,
  canExecute: state => {
    return !!state.cursor || hasMulticursor(state)
  },
  exec: (dispatch, getState) => {
    const state = getState()
    const { cursor } = state
    const value = cursor ? headValue(state, cursor) : undefined
    // A collapsed selection is the caret. A thought that has no delimiter to split on is split at the caret instead.
    // The offsets only belong to the thought that owns the selection: under a multiselect, every other thought reads
    // an empty range, so it is left alone unless a delimiter splits it.
    const offsets = selectionOffsets(state)
    const caretOffset = offsets && offsets.start === offsets.end ? offsets.start : null
    const sentences = value !== undefined ? splitSentence(value, caretOffset) : []

    if (sentences.length <= 1) {
      dispatch(alert('Nothing to split.'))
      return
    }

    // Splitting changes the value of the thought, so it is not allowed if the thought cannot be edited
    const restriction = cursor && editRestriction(state, head(cursor))
    if (restriction) {
      dispatch(alert(`"${ellipsize(value)}" is ${restriction} and cannot be split.`))
      return false
    }

    dispatch(splitSentences({ caretOffset }))
  },
} satisfies Command

export default splitSentencesCommand
