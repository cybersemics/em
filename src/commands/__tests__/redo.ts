import { cursorBackActionCreator as cursorBack } from '../../actions/cursorBack'
import { cursorDownActionCreator as cursorDown } from '../../actions/cursorDown'
import { cursorUpActionCreator as cursorUp } from '../../actions/cursorUp'
import { importTextActionCreator as importText } from '../../actions/importText'
import { indentActionCreator as indent } from '../../actions/indent'
import { newThoughtActionCreator as newThought } from '../../actions/newThought'
import { redoActionCreator as redo } from '../../actions/redo'
import { setCursorActionCreator as setCursorAt } from '../../actions/setCursor'
import { undoActionCreator as undo } from '../../actions/undo'
import { HOME_TOKEN } from '../../constants'
import childIdsToThoughts from '../../selectors/childIdsToThoughts'
import exportContext from '../../selectors/exportContext'
import isRedoEnabled from '../../selectors/isRedoEnabled'
import store from '../../stores/app'
import contextToPathOrThrow from '../../test-helpers/contextToPathOrThrow'
import { editThoughtByContextActionCreator as editThought } from '../../test-helpers/editThoughtByContext'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'

beforeEach(initStore)

it('redo thought change', () => {
  store.dispatch([
    importText({
      text: `
        - a
        - b`,
    }),
    { type: 'cursorUp' },
    editThought(['a'], 'aa'),
    undo(),
  ])

  const exportedBeforeRedo = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')

  const expectedOutputAfterUndo = `- ${HOME_TOKEN}
  - a
  - b`

  expect(exportedBeforeRedo).toEqual(expectedOutputAfterUndo)

  // redo thought change
  store.dispatch(redo())

  const exportedAfterRedo = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')

  const expectedOutputAfterRedo = `- ${HOME_TOKEN}
  - aa
  - b`

  expect(exportedAfterRedo).toEqual(expectedOutputAfterRedo)
})

it('group contiguous navigation actions preceding a thought change on redo', () => {
  store.dispatch([
    importText({
      text: `
        - a
        - b
        - c`,
    }),
    setCursor(['c']),
    cursorUp(),
    indent(),
    cursorUp(),
    editThought(['a'], 'arizona'),
    setCursor(['arizona', 'b']),
    cursorBack(),
    cursorUp(),
    cursorDown(),

    editThought(['arizona', 'b'], 'boston'),
    cursorDown(),
    undo(),
    undo(),
    // redo all actions preceding a thoughtchange as a single operation
    redo(),
  ])

  const cursorAfterFirstRedo = childIdsToThoughts(store.getState(), store.getState().cursor!)
  expect(cursorAfterFirstRedo).toMatchObject([{ value: 'arizona', rank: 0 }])

  store.dispatch(redo())
  const state = store.getState()
  const cursorAfterSecondRedo = childIdsToThoughts(store.getState(), store.getState().cursor!)
  expect(cursorAfterSecondRedo).toMatchObject([{ value: 'arizona' }, { value: 'boston' }])

  const exportedAfterRedo = exportContext(state, [HOME_TOKEN], 'text/plain')
  const expectedOutputAfterRedo = `- ${HOME_TOKEN}
  - arizona
    - boston
  - c`

  expect(exportedAfterRedo).toEqual(expectedOutputAfterRedo)
})

it('redo contiguous changes', () => {
  store.dispatch([
    importText({
      text: `
        - A
        - B`,
    }),
    editThought(['A'], 'Atlantic'),
    editThought(['Atlantic'], 'Atlantic '),
    editThought(['Atlantic '], 'Atlantic City'),
    undo(),
  ])

  const exportedBeforeRedo = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')

  const expectedOutputBeforeRedo = `- ${HOME_TOKEN}
  - A
  - B`

  expect(exportedBeforeRedo).toEqual(expectedOutputBeforeRedo)

  store.dispatch({
    type: 'redo',
  })

  const exportedAfterRedo = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')

  const expectedOutputAfterRedo = `- ${HOME_TOKEN}
  - Atlantic City
  - B`

  expect(exportedAfterRedo).toEqual(expectedOutputAfterRedo)
})

describe('moving the cursor after an undo', () => {
  it('keeps the redo history when the caret moves within the thought', () => {
    store.dispatch(importText({ text: `- ab` }))
    const ab = contextToPathOrThrow(store.getState(), ['ab'], 'redo test')
    store.dispatch([setCursorAt({ path: ab, offset: 2 }), newThought({ value: '' }), undo()])

    // set the caret between a and b
    store.dispatch(setCursorAt({ path: ab, offset: 1 }))

    expect(store.getState().cursorOffset).toBe(1)
    expect(isRedoEnabled(store.getState())).toBe(true)

    store.dispatch(redo())

    const state = store.getState()
    expect(exportContext(state, [HOME_TOKEN], 'text/plain')).toEqual(`- ${HOME_TOKEN}
  - ab
  - `)
    expect(childIdsToThoughts(state, state.cursor!)).toMatchObject([{ value: '' }])
  })

  it('keeps the redo history across several cursor moves, and Undo then returns to where the cursor was moved', () => {
    store.dispatch([
      importText({
        text: `
          - a
          - b
          - c`,
      }),
      setCursor(['a']),
      editThought(['a'], 'aa'),
      undo(),
      cursorDown(),
      cursorDown(),
    ])

    expect(childIdsToThoughts(store.getState(), store.getState().cursor!)).toMatchObject([{ value: 'c' }])

    store.dispatch(redo())

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toEqual(`- ${HOME_TOKEN}
  - aa
  - b
  - c`)
    expect(childIdsToThoughts(store.getState(), store.getState().cursor!)).toMatchObject([{ value: 'aa' }])

    store.dispatch(undo())

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toEqual(`- ${HOME_TOKEN}
  - a
  - b
  - c`)
    expect(childIdsToThoughts(store.getState(), store.getState().cursor!)).toMatchObject([{ value: 'c' }])

    store.dispatch(redo())

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toEqual(`- ${HOME_TOKEN}
  - aa
  - b
  - c`)
  })

  it('redoes every undone step after a cursor move, not just the next one', () => {
    store.dispatch([
      importText({
        text: `
          - a
          - b
          - c`,
      }),
      setCursor(['a']),
      editThought(['a'], 'aa'),
      setCursor(['b']),
      editThought(['b'], 'bb'),
      undo(),
      undo(),
      setCursor(['c']),
      redo(),
      redo(),
    ])

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toEqual(`- ${HOME_TOKEN}
  - aa
  - bb
  - c`)
    expect(childIdsToThoughts(store.getState(), store.getState().cursor!)).toMatchObject([{ value: 'bb' }])
  })

  it('discards the redo history once a thought is changed', () => {
    store.dispatch([
      importText({
        text: `
          - a
          - b`,
      }),
      setCursor(['a']),
      editThought(['a'], 'aa'),
      undo(),
      cursorDown(),
      editThought(['b'], 'bb'),
    ])

    expect(isRedoEnabled(store.getState())).toBe(false)
  })
})
