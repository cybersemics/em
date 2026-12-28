import { screen } from '@testing-library/react'
import { act } from 'react'
import { importTextActionCreator as importText } from '../../actions/importText'
import { keyboardOpenActionCreator as keyboardOpen } from '../../actions/keyboardOpen'
import { newThoughtActionCreator as newThought } from '../../actions/newThought'
import { setSortPreferenceActionCreator as setSortPreference } from '../../actions/setSortPreference'
import { executeCommand, executeCommandWithMulticursor } from '../../commands'
import { EMPTY_SPACE, HOME_TOKEN } from '../../constants'
import * as selection from '../../device/selection'
import exportContext from '../../selectors/exportContext'
import rootedParentOf from '../../selectors/rootedParentOf'
import simplifyPath from '../../selectors/simplifyPath'
import store from '../../stores/app'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import createTestApp, { cleanupTestApp } from '../../test-helpers/createTestApp'
import { editThoughtByContextActionCreator as editThought } from '../../test-helpers/editThoughtByContext'
import initStore from '../../test-helpers/initStore'
import findThoughtByText from '../../test-helpers/queries/findThoughtByText'
import selectRange from '../../test-helpers/selectRange'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import splitSentencesCommand from '../splitSentences'

beforeEach(initStore)

describe('splitSentences', () => {
  it('splits a thought with multiple sentences', () => {
    store.dispatch([
      importText({
        text: `
          - This is sentence one. This is sentence two. This is sentence three.
        `,
      }),
      setCursor(['This is sentence one. This is sentence two. This is sentence three.']),
    ])

    executeCommand(splitSentencesCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - This is sentence one.
  - This is sentence two.
  - This is sentence three.`)
  })

  it('splits a thought with multiple sentences all wrapped in a single bold tag', () => {
    store.dispatch([
      newThought({ value: '' }),
      setCursor(['']),
      editThought([''], '<b>This is sentence one. This is sentence two. This is sentence three.</b>'),
    ])

    executeCommand(splitSentencesCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - **This is sentence one.**
  - **This is sentence two.**
  - **This is sentence three.**`)
  })

  it('splits a thought when only the period is formatted', () => {
    store.dispatch([newThought({ value: '' }), setCursor(['']), editThought([''], 'Hello<b>.</b> World.')])

    executeCommand(splitSentencesCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/html')
    expect(exported).toBe(`<ul>
  <li>${HOME_TOKEN}${EMPTY_SPACE}
    <ul>
      <li>Hello<b>.</b></li>
      <li>World.</li>
    </ul>
  </li>
</ul>`)
  })

  it('does not split a thought with a single sentence and a font tag', () => {
    store.dispatch([
      newThought({ value: '' }),
      setCursor(['']),
      editThought([''], `<font color="#000000" style="background-color: rgb(0, 214, 136);">font</font>`),
    ])

    executeCommand(splitSentencesCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/html')
    expect(exported).toBe(`<ul>
  <li>${HOME_TOKEN}${EMPTY_SPACE}
    <ul>
      <li><font color="#000000" style="background-color: rgb(0, 214, 136);">font</font></li>
    </ul>
  </li>
</ul>`)
  })

  it('splits a thought with a multiple comma-delimited sentences plus a font tag', () => {
    store.dispatch([
      newThought({ value: '' }),
      setCursor(['']),
      editThought(
        [''],
        `<font color="#000000" style="background-color: rgb(0, 214, 136);">comma one, comma two</font></li>`,
      ),
    ])

    executeCommand(splitSentencesCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/html')
    expect(exported).toBe(`<ul>
  <li>${HOME_TOKEN}${EMPTY_SPACE}
    <ul>
      <li><font color="#000000" style="background-color: rgb(0, 214, 136);">comma one</font></li>
      <li><font color="#000000" style="background-color: rgb(0, 214, 136);">comma two</font></li>
    </ul>
  </li>
</ul>`)
  })

  it('does not split a thought with a single sentence', () => {
    store.dispatch([
      importText({
        text: `
          - This is a single sentence.
        `,
      }),
      setCursor(['This is a single sentence.']),
    ])

    executeCommand(splitSentencesCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - This is a single sentence.`)
  })

  it('handles sentences with punctuation and special characters', () => {
    store.dispatch([
      importText({
        text: `
          - Hello, world! How are you? I'm fine, thanks.
        `,
      }),
      setCursor(["Hello, world! How are you? I'm fine, thanks."]),
    ])

    executeCommand(splitSentencesCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - Hello, world!
  - How are you?
  - I'm fine, thanks.`)
  })

  it('splits by comma if have only one sentence', () => {
    store.dispatch([
      importText({
        text: `
          - Gödel, Escher, Bach
        `,
      }),
      setCursor(['Gödel, Escher, Bach']),
    ])

    executeCommand(splitSentencesCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - Gödel
  - Escher
  - Bach`)
  })

  it('splits by comma only, not "and", when a comma is present', () => {
    store.dispatch([
      importText({
        text: `
          - me, you, he and she, them, thus, and, me
        `,
      }),
      setCursor(['me, you, he and she, them, thus, and, me']),
    ])

    executeCommand(splitSentencesCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - me
  - you
  - he and she
  - them
  - thus
  - and
  - me`)
  })

  it('splits by the word "and" if there is no comma', () => {
    store.dispatch([
      importText({
        text: `
          - Alice and the Lion
        `,
      }),
      setCursor(['Alice and the Lion']),
    ])

    executeCommand(splitSentencesCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - Alice
  - the Lion`)
  })

  // https://github.com/cybersemics/em/issues/4810
  it('does not split by "and" within a word', () => {
    store.dispatch([
      importText({
        text: `
          - Standard
        `,
      }),
      setCursor(['Standard']),
    ])

    executeCommand(splitSentencesCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - Standard`)
  })

  it('splits thought with dash into main thought and child', () => {
    store.dispatch([
      importText({
        text: `
          - one - 1
        `,
      }),
      setCursor(['one - 1']),
    ])

    executeCommand(splitSentencesCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - one
    - 1`)
  })

  // https://github.com/cybersemics/em/issues/3525
  it('splits by comma when both a comma and a dash are present', () => {
    store.dispatch([
      importText({
        text: `
          - Jeff Koons, Jean-Michel Basquiat (creator of Untitled), Cindy Sherman (a photographer), Richard Prince
        `,
      }),
      setCursor([
        'Jeff Koons, Jean-Michel Basquiat (creator of Untitled), Cindy Sherman (a photographer), Richard Prince',
      ]),
    ])

    executeCommand(splitSentencesCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - Jeff Koons
  - Jean-Michel Basquiat (creator of Untitled)
  - Cindy Sherman (a photographer)
  - Richard Prince`)
  })

  it('splits by sentences when both dash and multiple sentences are present', () => {
    store.dispatch([
      importText({
        text: `
          - one - 1. two. three.
        `,
      }),
      setCursor(['one - 1. two. three.']),
    ])

    executeCommand(splitSentencesCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - one - 1.
  - two.
  - three.`)
  })

  // https://github.com/cybersemics/em/issues/4675
  it('does not enter edit mode if the keyboard is closed', () => {
    store.dispatch([
      importText({
        text: `
          - one. two. three.
        `,
      }),
      setCursor(['one. two. three.']),
      keyboardOpen({ value: false }),
    ])

    executeCommand(splitSentencesCommand, { store })

    expect(store.getState().isKeyboardOpen).toBe(false)
  })

  // https://github.com/cybersemics/em/issues/4675
  it('stays in edit mode if the keyboard is open', () => {
    store.dispatch([
      importText({
        text: `
          - one. two. three.
        `,
      }),
      setCursor(['one. two. three.']),
      keyboardOpen({ value: true }),
    ])

    executeCommand(splitSentencesCommand, { store })

    expect(store.getState().isKeyboardOpen).toBe(true)
  })

  it('keeps the split thoughts in order in a context sorted by Created', () => {
    store.dispatch([
      importText({
        text: `
          - One. Two. Three. Four. Five. Six.
        `,
      }),
      setCursor(['One. Two. Three. Four. Five. Six.']),
    ])

    // Advance the clock between each step so that the thought, the sort preference, and the split thoughts all have
    // distinct created timestamps, as they do when a user sorts a context and splits a thought in it some time later.
    vi.advanceTimersByTime(1000)

    const state = store.getState()
    store.dispatch(
      setSortPreference({
        simplePath: simplifyPath(state, rootedParentOf(state, state.cursor!)),
        sortPreference: { type: 'Created', direction: 'Asc' },
      }),
    )

    vi.advanceTimersByTime(1000)

    executeCommand(splitSentencesCommand, { store })

    // The split thoughts are all created within the same millisecond, so they tie on the sort condition and fall back
    // to their rank, which must follow the order the sentences were split in (#4085).
    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain', { excludeMeta: true })
    expect(exported).toBe(`- ${HOME_TOKEN}
  - One.
  - Two.
  - Three.
  - Four.
  - Five.
  - Six.`)
  })

  it.each([
    { attribute: '=readonly', message: '"One. Two." is read-only and cannot be split.' },
    { attribute: '=uneditable', message: '"One. Two." is uneditable and cannot be split.' },
  ])('alerts instead of splitting a $attribute thought', ({ attribute, message }) => {
    store.dispatch([
      importText({
        text: `
          - One. Two.
            - ${attribute}
        `,
      }),
      setCursor(['One. Two.']),
    ])

    executeCommand(splitSentencesCommand, { store })

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - One. Two.
    - ${attribute}`)
    expect(store.getState().alert?.value).toBe(message)
  })

  describe('multicursor', () => {
    it('splits the other selected thoughts when one is =readonly', () => {
      store.dispatch([
        importText({
          text: `
            - One. Two.
              - =readonly
            - Three. Four.
          `,
        }),
        setCursor(['One. Two.']),
        addMulticursor(['One. Two.']),
        addMulticursor(['Three. Four.']),
      ])

      executeCommandWithMulticursor(splitSentencesCommand, { store })

      expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - One. Two.
    - =readonly
  - Three.
  - Four.`)
    })

    it('splits sentences in multiple thoughts', async () => {
      store.dispatch([
        importText({
          text: `
            - A. This is A. More A.
            - B. This is B.
            - C. This is C. More C.
          `,
        }),
        setCursor(['A. This is A. More A.']),
        addMulticursor(['A. This is A. More A.']),
        addMulticursor(['C. This is C. More C.']),
      ])

      executeCommandWithMulticursor(splitSentencesCommand, { store })

      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
      expect(exported).toBe(`- ${HOME_TOKEN}
  - A.
  - This is A.
  - More A.
  - B. This is B.
  - C.
  - This is C.
  - More C.`)
    })

    // https://github.com/cybersemics/em/issues/4396
    it('splits thoughts with a colon into a main thought and child', async () => {
      store.dispatch([
        importText({
          text: `
            - Start: 1
            - End: 5
          `,
        }),
        setCursor(['Start: 1']),
        addMulticursor(['Start: 1']),
        addMulticursor(['End: 5']),
      ])

      executeCommandWithMulticursor(splitSentencesCommand, { store })

      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
      expect(exported).toBe(`- ${HOME_TOKEN}
  - Start
    - 1
  - End
    - 5`)
    })

    it('handles mixed scenarios with single and multiple sentences', async () => {
      store.dispatch([
        importText({
          text: `
            - One sentence only.
            - Two sentences here. And the second one.
            - Three now. Middle sentence. Last one.
          `,
        }),
        setCursor(['One sentence only.']),
        addMulticursor(['One sentence only.']),
        addMulticursor(['Two sentences here. And the second one.']),
        addMulticursor(['Three now. Middle sentence. Last one.']),
      ])

      executeCommandWithMulticursor(splitSentencesCommand, { store })

      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
      expect(exported).toBe(`- ${HOME_TOKEN}
  - One sentence only.
  - Two sentences here.
  - And the second one.
  - Three now.
  - Middle sentence.
  - Last one.`)
    })
  })

  describe('caret', () => {
    beforeEach(createTestApp)
    afterEach(cleanupTestApp)

    it('splits a thought with no delimiter at the caret into a main thought and a child', async () => {
      act(() => {
        store.dispatch([newThought({ value: 'Hello world' }), setCursor(['Hello world'])])
      })

      await act(vi.runOnlyPendingTimersAsync)

      const thought = await findThoughtByText('Hello world')
      selectRange(thought!, 5, 5)

      act(() => {
        executeCommand(splitSentencesCommand, { store })
      })

      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
      expect(exported).toBe(`- ${HOME_TOKEN}
  - Hello
    - world`)
    })

    it('splits at a delimiter rather than at the caret when the thought has one', async () => {
      act(() => {
        store.dispatch([newThought({ value: 'one, two' }), setCursor(['one, two'])])
      })

      await act(vi.runOnlyPendingTimersAsync)

      const thought = await findThoughtByText('one, two')
      selectRange(thought!, 2, 2)

      act(() => {
        executeCommand(splitSentencesCommand, { store })
      })

      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
      expect(exported).toBe(`- ${HOME_TOKEN}
  - one
  - two`)
    })

    it('alerts that there is nothing to split when the caret is at the end of the thought', async () => {
      act(() => {
        store.dispatch([newThought({ value: 'Hello world' }), setCursor(['Hello world'])])
      })

      await act(vi.runOnlyPendingTimersAsync)

      const thought = await findThoughtByText('Hello world')
      selection.set(thought, { end: true })

      act(() => {
        executeCommand(splitSentencesCommand, { store })
      })

      const alert = await screen.findByText('Nothing to split.')
      expect(alert).toBeTruthy()

      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
      expect(exported).toBe(`- ${HOME_TOKEN}
  - Hello world`)
    })

    it('does not split at the caret when a range of text is selected', async () => {
      act(() => {
        store.dispatch([newThought({ value: 'Hello world' }), setCursor(['Hello world'])])
      })

      await act(vi.runOnlyPendingTimersAsync)

      const thought = await findThoughtByText('Hello world')
      selectRange(thought!, 2, 5)

      act(() => {
        executeCommand(splitSentencesCommand, { store })
      })

      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
      expect(exported).toBe(`- ${HOME_TOKEN}
  - Hello world`)
    })

    it('splits only the thought that has the caret when several thoughts are selected', async () => {
      act(() => {
        store.dispatch([
          importText({
            text: `
              - Hello world
              - Another thought
            `,
          }),
          setCursor(['Hello world']),
          addMulticursor(['Hello world']),
          addMulticursor(['Another thought']),
        ])
      })

      await act(vi.runOnlyPendingTimersAsync)

      const thought = await findThoughtByText('Hello world')
      selectRange(thought!, 5, 5)

      act(() => {
        executeCommandWithMulticursor(splitSentencesCommand, { store })
      })

      // The caret belongs to the first thought alone. The second is not sliced at its offset.
      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
      expect(exported).toBe(`- ${HOME_TOKEN}
  - Hello
    - world
  - Another thought`)
    })
  })
})
