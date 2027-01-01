import { importTextActionCreator as importText } from '../../actions/importText'
import { setCursorActionCreator as setCursorAction } from '../../actions/setCursor'
import { setIsMulticursorExecutingActionCreator as setIsMulticursorExecuting } from '../../actions/setIsMulticursorExecuting'
import { toggleHiddenThoughtsActionCreator as toggleHiddenThoughts } from '../../actions/toggleHiddenThoughts'
import { updateThoughtsActionCreator as updateThoughts } from '../../actions/updateThoughts'
import { executeCommand, executeCommandWithMulticursor } from '../../commands'
import clearThoughtCommand from '../../commands/clearThought'
import closeCommandCenter from '../../commands/closeCommandCenter'
import contextToPath from '../../selectors/contextToPath'
import noteCursorPath from '../../selectors/noteCursorPath'
import store from '../../stores/app'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import contextToThought from '../../test-helpers/contextToThought'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import hashPath from '../../util/hashPath'
import pathToContext from '../../util/pathToContext'
import timestamp from '../../util/timestamp'
import openCommandCenter from '../openCommandCenter'

// The Command Center is only shown on touch devices, so emulate a touch device for these tests.
vi.mock('../../browser', async importOriginal => {
  const actual = await importOriginal<typeof import('../../browser')>()
  return { ...actual, isTouch: true }
})

beforeEach(initStore)

describe('openCommandCenter', () => {
  it('opens the Command Center on the cursor thought', () => {
    store.dispatch([
      importText({
        text: `
          - a
          - b`,
      }),
      setCursor(['a']),
    ])

    executeCommand(openCommandCenter, { store })

    expect(store.getState().showCommandCenter).toBe(true)
    expect(Object.keys(store.getState().multicursors).length).toBe(1)
  })

  // https://github.com/cybersemics/em/issues/6650
  it("keeps the cursor's subthoughts visible when another thought is updated while it is open", () => {
    store.dispatch([
      importText({
        text: `
          - a
            - b
            - c
          - d`,
      }),
      setCursor(['a']),
    ])

    executeCommand(openCommandCenter, { store })

    // an update from another device, which recalculates expansion
    const d = contextToThought(store.getState(), ['d'])!
    store.dispatch(
      updateThoughts({
        thoughtIndexUpdates: { [d.id]: { ...d, lastUpdated: timestamp() } },
        lexemeIndexUpdates: {},
        local: false,
        remote: false,
      }),
    )

    const state = store.getState()
    expect(state.showCommandCenter).toBe(true)
    expect(state.expanded[hashPath(contextToPath(state, ['a'])!)]).toBeDefined()
  })

  it('re-opens the Command Center when it was hidden while the multiselection was edited', () => {
    store.dispatch([
      importText({
        text: `
          - a
          - b
          - c`,
      }),
      setCursor(['a']),
      addMulticursor(['a']),
      addMulticursor(['b']),
    ])

    // Clear Thought enters multi edit mode, which hides the Command Center but keeps the multiselection.
    executeCommandWithMulticursor(clearThoughtCommand, { store })

    expect(store.getState().showCommandCenter).toBe(false)
    expect(Object.keys(store.getState().multicursors).length).toBe(2)

    // The user can see that the Command Center is closed, so swiping up must bring it back rather than treat the
    // surviving multiselection as proof that it is already open.
    executeCommand(openCommandCenter, { store })

    expect(store.getState().showCommandCenter).toBe(true)
    expect(Object.keys(store.getState().multicursors).length).toBe(2)
  })

  it('re-opens the Command Center after it was closed while a multicursor command was executing', () => {
    store.dispatch([
      importText({
        text: `
          - a
          - b`,
      }),
      setCursor(['a']),
      addMulticursor(['a']),
    ])

    // An asynchronous multicursor command (e.g. Generate Thought) brackets its edits with setIsMulticursorExecuting,
    // during which multicursorAlertMiddleware ignores multiselection changes.
    store.dispatch(setIsMulticursorExecuting({ value: true, undoLabel: 'generateThought' }))

    executeCommand(closeCommandCenter, { store })

    expect(store.getState().showCommandCenter).toBe(false)
    expect(Object.keys(store.getState().multicursors).length).toBe(0)

    // Swiping back up must re-open it rather than wait for the command to finish.
    executeCommand(openCommandCenter, { store })

    expect(store.getState().showCommandCenter).toBe(true)
    expect(Object.keys(store.getState().multicursors).length).toBe(1)
  })

  describe('with the caret in a note', () => {
    /** Returns the selected thoughts, each as the values of its path. */
    const selectedContexts = () => {
      const state = store.getState()
      return Object.values(state.multicursors).map(path => pathToContext(state, path))
    }

    /** Sets the caret in the note of the thought at the given context. */
    const setCaretInNote = (context: string[]) => {
      const state = store.getState()
      store.dispatch(setCursorAction({ path: noteCursorPath(state, contextToPath(state, context)!) }))
    }

    it('selects the thought the note belongs to', () => {
      store.dispatch([importText({ text: '- a\n  - =note\n    - n' })])
      setCaretInNote(['a'])

      executeCommand(openCommandCenter, { store })

      expect(selectedContexts()).toEqual([['a']])
    })

    it('selects the text of a literal note with hidden thoughts shown, where it is a thought of its own', () => {
      store.dispatch([importText({ text: '- a\n  - =note\n    - n' }), toggleHiddenThoughts()])
      setCaretInNote(['a'])

      executeCommand(openCommandCenter, { store })

      expect(selectedContexts()).toEqual([['a', '=note', 'n']])
    })

    it('selects the thought a path-based note belongs to with hidden thoughts shown', () => {
      store.dispatch([
        importText({ text: '- a\n  - =note\n    - =path\n      - b\n  - b\n    - seed' }),
        toggleHiddenThoughts(),
      ])
      setCaretInNote(['a'])

      executeCommand(openCommandCenter, { store })

      expect(selectedContexts()).toEqual([['a']])
    })
  })
})
