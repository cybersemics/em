import { renderHook } from '@testing-library/react'
import { PropsWithChildren, act, createElement } from 'react'
import { Provider } from 'react-redux'
import Path from '../../@types/Path'
import { importTextActionCreator as importText } from '../../actions/importText'
import { setCursorActionCreator as setCursorByPath } from '../../actions/setCursor'
import * as selection from '../../device/selection'
import contextToPath from '../../selectors/contextToPath'
import store from '../../stores/app'
import dispatch from '../../test-helpers/dispatch'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import appendToPath from '../../util/appendToPath'
import head from '../../util/head'
import useFauxCaretCssVars from '../useFauxCaretCssVars'

// The faux caret is only shown on iOS Safari.
vi.mock('../../browser', async importOriginal => {
  const actual = await importOriginal<typeof import('../../browser')>()
  return { ...actual, isTouch: true, isSafari: () => true }
})

/** Provides the Redux store to the hook under test. */
const wrapper = ({ children }: PropsWithChildren) => createElement(Provider, { store, children })

/** Returns the faux caret CSS variables of the TreeNode at the given path, once its effect has run. */
const fauxCaretStyles = async (path: Path, { isCursor }: { isCursor: boolean }) => {
  // Place the caret on an element at offset 0, before its text, which is where the faux caret at the start is drawn.
  const element = document.createElement('div')
  element.textContent = 'text'
  document.body.append(element)
  selection.restore({ node: element, offset: 0 })

  const { result } = renderHook(
    () => useFauxCaretCssVars({ editing: true, fadeThoughtElement: null, isCursor, isTableCol1: false, path }),
    { wrapper },
  )
  await act(vi.runOnlyPendingTimersAsync)
  element.remove()
  return result.current.styles
}

/** Returns the path of a thought by its context. */
const pathOf = (context: string[]) => contextToPath(store.getState(), context)!

beforeEach(initStore)

describe('a note rendered by the Note component shows its faux caret through its thought', () => {
  it('a path-based note', async () => {
    await dispatch([
      importText({
        text: `
          - a
            - =note
              - =path
                - b
            - b
              - Note
        `,
      }),
      setCursor(['a', '=note']),
    ])

    const styles = await fauxCaretStyles(pathOf(['a']), { isCursor: false })
    expect(styles['--faux-caret-note-line-start-opacity']).toBeUndefined()
  })

  it('a note inherited from =children/=note', async () => {
    await dispatch([
      importText({
        text: `
          - p
            - =children
              - =note
                - Shared
            - a
        `,
      }),
    ])
    const noteId = head(pathOf(['p', '=children', '=note']))
    await dispatch([setCursorByPath({ path: appendToPath(pathOf(['p', 'a']), noteId) })])

    const styles = await fauxCaretStyles(pathOf(['p', 'a']), { isCursor: false })
    expect(styles['--faux-caret-note-line-start-opacity']).toBeUndefined()
  })
})

describe('a literal note', () => {
  beforeEach(async () => {
    await dispatch([
      importText({
        text: `
          - a
            - =note
              - Note
        `,
      }),
      setCursor(['a', '=note', 'Note']),
    ])
  })

  it('shows the faux caret of a thought on its own node', async () => {
    const styles = await fauxCaretStyles(pathOf(['a', '=note', 'Note']), { isCursor: true })
    expect(styles['--faux-caret-line-start-opacity']).toBeUndefined()
  })

  // The Note component renders no literal note, so the node of the thought it belongs to has no note caret to show.
  it('shows no note faux caret on the node of the thought it belongs to', async () => {
    const styles = await fauxCaretStyles(pathOf(['a']), { isCursor: false })
    expect(styles['--faux-caret-note-line-start-opacity']).toBe(0)
  })
})
