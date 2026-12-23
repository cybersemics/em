import { render, screen } from '@testing-library/react'
import { act, createElement } from 'react'
import { Provider } from 'react-redux'
import Path from '../../@types/Path'
import { importTextActionCreator as importText } from '../../actions/importText'
import { keyboardOpenActionCreator as keyboardOpen } from '../../actions/keyboardOpen'
import { setCursorActionCreator as setCursorByPath } from '../../actions/setCursor'
import * as selection from '../../device/selection'
import contextToPath from '../../selectors/contextToPath'
import store from '../../stores/app'
import dispatch from '../../test-helpers/dispatch'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import appendToPath from '../../util/appendToPath'
import head from '../../util/head'
import FauxCaret from '../FauxCaret'

// The faux caret is only shown on iOS Safari.
vi.mock('../../browser', async importOriginal => {
  const actual = await importOriginal<typeof import('../../browser')>()
  return { ...actual, isTouch: true, isSafari: () => true }
})

/** Renders the positioned faux caret of the TreeNode at the given path and returns it once its effect has run. */
const renderPositionedCaret = async (path: Path) => {
  // Place the caret in the middle of some text. JSDOM does no layout, so its rect is all zeros (see setupTests), which
  // is enough for the faux caret to be shown, though not where.
  const element = document.createElement('div')
  element.textContent = 'text'
  document.body.append(element)
  selection.restore({ node: element.firstChild!, offset: 2 })

  const wrapperElement = document.createElement('div')
  render(
    createElement(Provider, {
      store,
      children: createElement(FauxCaret, { caretType: 'positioned', path, wrapperElement }),
    }),
  )
  await act(vi.runOnlyPendingTimersAsync)
  element.remove()
  return screen.getByText('|')
}

/** Returns the path of a thought by its context. */
const pathOf = (context: string[]) => contextToPath(store.getState(), context)!

beforeEach(initStore)

// https://github.com/cybersemics/em/issues/5491
describe('positioned faux caret', () => {
  it('is shown on a thought when the caret is in its path-based note', async () => {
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
      keyboardOpen({ value: true }),
    ])

    expect(await renderPositionedCaret(pathOf(['a']))).toBeVisible()
  })

  it('is shown on a thought when the caret is in the note it inherits from =children/=note', async () => {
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
    await dispatch([setCursorByPath({ path: appendToPath(pathOf(['p', 'a']), noteId) }), keyboardOpen({ value: true })])

    expect(await renderPositionedCaret(pathOf(['p', 'a']))).toBeVisible()
  })

  describe('literal note', () => {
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
        keyboardOpen({ value: true }),
      ])
    })

    it('is shown on the node of the note', async () => {
      expect(await renderPositionedCaret(pathOf(['a', '=note', 'Note']))).toBeVisible()
    })

    it('is not shown on the thought the note belongs to', async () => {
      expect(await renderPositionedCaret(pathOf(['a']))).not.toBeVisible()
    })
  })
})
