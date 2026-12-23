import { fireEvent } from '@testing-library/dom'
import { render } from '@testing-library/react'
import { act, createElement } from 'react'
import { Provider } from 'react-redux'
import SimplePath from '../../@types/SimplePath'
import { importTextActionCreator as importText } from '../../actions/importText'
import { keyboardOpenActionCreator as keyboardOpen } from '../../actions/keyboardOpen'
import { toggleContextViewActionCreator as toggleContextView } from '../../actions/toggleContextView'
import { executeCommandWithMulticursor } from '../../commands'
import clearThoughtCommand from '../../commands/clearThought'
import { HOME_TOKEN } from '../../constants'
import * as selection from '../../device/selection'
import contextToPath from '../../selectors/contextToPath'
import exportContext from '../../selectors/exportContext'
import store from '../../stores/app'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import dispatch from '../../test-helpers/dispatch'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import Editable from '../Editable'

// The focus retarget that follows iOS autocomplete (#4467) is only installed on Mobile Safari.
vi.mock('../../browser', async importOriginal => {
  const actual = await importOriginal<typeof import('../../browser')>()
  return { ...actual, isTouch: true, isSafari: () => true }
})

beforeEach(initStore)

// Only the DOM half of the scenario can be emulated here: typing the next word depends on the caret that
// selection.set restores, and jsdom does not move focus with the selection. The space surviving in the editable is
// what the next keystroke lands after, so it is the observable that regressed.
it('keeps the space that commits an iOS autocorrect in the editable (#4828)', async () => {
  await dispatch([importText({ text: '- Adf' }), setCursor(['Adf'])])

  const simplePath = contextToPath(store.getState(), ['Adf']) as SimplePath
  const { container } = render(
    createElement(Provider, {
      store,
      children: createElement(Editable, {
        isEditing: true,
        isVisible: true,
        path: simplePath,
        rank: 0,
        simplePath,
      }),
    }),
  )
  const editable = container.querySelector('[data-editable]') as HTMLElement
  // Focusing the editable sets the cursor on the thought, which re-renders it.
  act(() => {
    editable.focus()
  })

  // Pressing space on a misspelled word makes iOS replace the word...
  editable.innerHTML = 'All'
  selection.set(editable, { offset: 'All'.length })
  fireEvent.input(editable, { inputType: 'insertReplacementText' })

  // ...and then insert the space that committed the correction.
  editable.innerHTML = 'All '
  selection.set(editable, { offset: 'All '.length })
  fireEvent.input(editable, { inputType: 'insertText', data: ' ' })

  // the focus retarget blurs and refocuses the editable on the next animation frame
  await act(vi.runAllTimersAsync)

  // The editable the user is typing into must keep the space, otherwise the next word they type is appended
  // directly to the corrected word ("Allthings").
  expect(editable.textContent).toBe('All ')

  // The value committed to Redux is trimmed. It is the divergence between the two that regressed: the retarget's
  // blur used to resync the editable to this trimmed value.
  const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
  expect(exported).toEqual(`- ${HOME_TOKEN}
  - All`)
})

it('does not end the renaming of a thought in the context view on an iOS autocorrect', async () => {
  await dispatch([
    importText({ text: '- a\n  - Adfcat\n- b\n  - Adfcat' }),
    setCursor(['a', 'Adfcat']),
    toggleContextView(),
  ])

  const simplePath = contextToPath(store.getState(), ['a', 'Adfcat']) as SimplePath
  const { container } = render(
    createElement(Provider, {
      store,
      children: createElement(Editable, {
        isEditing: true,
        isVisible: true,
        path: simplePath,
        rank: 0,
        simplePath,
      }),
    }),
  )
  const editable = container.querySelector('[data-editable]') as HTMLElement
  act(() => {
    editable.focus()
  })

  // the space is within the text, so it is not trimmed
  editable.innerHTML = 'Allcat'
  selection.set(editable, { offset: 'All'.length })
  fireEvent.input(editable, { inputType: 'insertReplacementText' })
  editable.innerHTML = 'All cat'
  selection.set(editable, { offset: 'All '.length })
  fireEvent.input(editable, { inputType: 'insertText', data: ' ' })
  // the focus retarget blurs and refocuses the editable on the next animation frame
  await act(vi.runAllTimersAsync)

  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toEqual(`- ${HOME_TOKEN}
  - a
    - Adfcat
  - b
    - Adfcat`)

  await act(async () => fireEvent.focusOut(editable))

  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toEqual(`- ${HOME_TOKEN}
  - a
    - All cat
  - b
    - All cat`)
})

it('keeps the caret after a character that is typed before the focus retarget that follows an iOS autocorrect', async () => {
  await dispatch([importText({ text: '- Adf' }), setCursor(['Adf'])])

  const simplePath = contextToPath(store.getState(), ['Adf']) as SimplePath
  const { container } = render(
    createElement(Provider, {
      store,
      children: createElement(Editable, {
        isEditing: true,
        isVisible: true,
        path: simplePath,
        rank: 0,
        simplePath,
      }),
    }),
  )
  const editable = container.querySelector('[data-editable]') as HTMLElement
  act(() => {
    editable.focus()
  })

  editable.innerHTML = 'All'
  selection.set(editable, { offset: 'All'.length })
  fireEvent.input(editable, { inputType: 'insertReplacementText' })
  editable.innerHTML = 'All '
  selection.set(editable, { offset: 'All '.length })
  fireEvent.input(editable, { inputType: 'insertText', data: ' ' })

  // the next character arrives before the animation frame in which the focus is retargeted
  editable.innerHTML = 'All b'
  selection.set(editable, { offset: 'All b'.length })
  fireEvent.input(editable, { inputType: 'insertText', data: 'b' })
  await act(vi.runAllTimersAsync)

  expect(selection.offsetThought()).toBe('All b'.length)
})

// https://github.com/cybersemics/em/pull/4692
it('keeps edit mode active through the iOS autocorrect focus retarget (#4692)', async () => {
  await dispatch([importText({ text: '- Adf' }), setCursor(['Adf']), keyboardOpen({ value: true })])

  const simplePath = contextToPath(store.getState(), ['Adf']) as SimplePath
  const { container } = render(
    createElement(Provider, {
      store,
      children: createElement(Editable, {
        isEditing: true,
        isVisible: true,
        path: simplePath,
        rank: 0,
        simplePath,
      }),
    }),
  )
  const editable = container.querySelector('[data-editable]') as HTMLElement
  // Focusing the editable sets the cursor on the thought, which re-renders it.
  act(() => {
    editable.focus()
  })

  // Pressing space on a misspelled word makes iOS replace the word...
  editable.innerHTML = 'All'
  selection.set(editable, { offset: 'All'.length })
  fireEvent.input(editable, { inputType: 'insertReplacementText' })

  // ...and then insert the space that committed the correction.
  editable.innerHTML = 'All '
  selection.set(editable, { offset: 'All '.length })
  fireEvent.input(editable, { inputType: 'insertText', data: ' ' })

  // the focus retarget blurs and refocuses the editable on the next animation frame
  await act(vi.runAllTimersAsync)

  // The retarget's blur is momentary and focus returns to the same editable, so the user is still editing and the
  // virtual keyboard is still up. If edit mode is left off, state.isKeyboardOpen disagrees with the visible keyboard
  // and useEditMode stops placing the caret, so the next re-render of the editable (e.g. from an undo) leaves the
  // caret at the beginning of the thought.
  expect(store.getState().isKeyboardOpen).toBe(true)
})

// https://github.com/cybersemics/em/pull/4520#issuecomment-5186318307
it('keeps multi edit mode through the focus retarget after an iOS autocorrect', async () => {
  await dispatch([
    importText({
      text: `
        - a
        - b
        - c`,
    }),
    setCursor(['a']),
    addMulticursor(['a']),
    addMulticursor(['b']),
    addMulticursor(['c']),
  ])

  // Clear Thought on the multiselection enters multi edit mode: the keyboard opens and the Command Center closes.
  await act(async () => {
    executeCommandWithMulticursor(clearThoughtCommand, { store })
  })
  expect(store.getState().isKeyboardOpen).toBe(true)
  expect(store.getState().showCommandCenter).toBe(false)

  const simplePath = contextToPath(store.getState(), ['a']) as SimplePath
  const { container } = render(
    createElement(Provider, {
      store,
      children: createElement(Editable, {
        isEditing: true,
        isVisible: true,
        path: simplePath,
        rank: 0,
        simplePath,
      }),
    }),
  )
  const editable = container.querySelector('[data-editable]') as HTMLElement
  // Focusing the editable sets the cursor on the thought, which re-renders it.
  act(() => {
    editable.focus()
  })

  // Pressing space on a misspelled word makes iOS replace the word...
  editable.innerHTML = 'hello'
  selection.set(editable, { offset: 'hello'.length })
  fireEvent.input(editable, { inputType: 'insertReplacementText' })

  // ...and then insert the space that committed the correction.
  editable.innerHTML = 'hello '
  selection.set(editable, { offset: 'hello '.length })
  fireEvent.input(editable, { inputType: 'insertText', data: ' ' })

  // the focus retarget blurs and refocuses the editable on the next animation frame
  await act(vi.runAllTimersAsync)

  // The retarget's momentary blur must not end the editing session: the keyboard stays open, the multiselection is
  // intact, and the Command Center stays closed rather than re-opening over the editing session.
  expect(store.getState().isKeyboardOpen).toBe(true)
  expect(store.getState().showCommandCenter).toBe(false)
  expect(Object.keys(store.getState().multicursors)).toHaveLength(3)
})

// https://github.com/cybersemics/em/issues/5676
it('does not scroll when the focus retarget moves focus after an iOS autocorrect', async () => {
  await dispatch([importText({ text: '- Adf' }), setCursor(['Adf'])])

  const simplePath = contextToPath(store.getState(), ['Adf']) as SimplePath
  const { container } = render(
    createElement(Provider, {
      store,
      children: createElement(Editable, {
        isEditing: true,
        isVisible: true,
        path: simplePath,
        rank: 0,
        simplePath,
      }),
    }),
  )
  const editable = container.querySelector('[data-editable]') as HTMLElement
  // Focusing the editable sets the cursor on the thought, which re-renders it.
  act(() => {
    editable.focus()
  })

  // Pressing space on a misspelled word makes iOS replace the word...
  editable.innerHTML = 'All'
  selection.set(editable, { offset: 'All'.length })
  fireEvent.input(editable, { inputType: 'insertReplacementText' })

  // ...and then insert the space that committed the correction.
  editable.innerHTML = 'All '
  selection.set(editable, { offset: 'All '.length })
  fireEvent.input(editable, { inputType: 'insertText', data: ' ' })

  const focus = vi.spyOn(HTMLElement.prototype, 'focus')

  // the focus retarget blurs and refocuses the editable on the next animation frame
  await act(vi.runAllTimersAsync)

  // On iOS 27, a focus that is allowed to scroll moves the cursor thought to the center of the screen.
  const focused = focus.mock.contexts.map((el, i) => ({ el, options: focus.mock.calls[i][0] }))
  expect(focused.some(({ el }) => el === editable)).toBe(true)
  expect(focused.some(({ el }) => el instanceof HTMLInputElement)).toBe(true)
  expect(focused.every(({ options }) => options?.preventScroll)).toBe(true)

  focus.mockRestore()
})
