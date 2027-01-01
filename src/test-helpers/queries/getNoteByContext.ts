import { screen } from '@testing-library/dom'
import store from '../../stores/app'
import hashPath from '../../util/hashPath'
import contextToPathOrThrow from '../contextToPathOrThrow'

/** Gets the editable of the note of the thought with the context, whether the note is literal, path-based or inherited. */
const getNoteByContext = (context: string[]): HTMLElement =>
  screen.getByTestId('note-' + hashPath(contextToPathOrThrow(store.getState(), context, 'getNoteByContext')))

export default getNoteByContext
