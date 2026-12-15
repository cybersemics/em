import { HOME_TOKEN } from '../../constants'
import exportContext from '../../selectors/exportContext'
import expectPathToEqual from '../../test-helpers/expectPathToEqual'
import newThoughtAtFirstMatch from '../../test-helpers/newThoughtAtFirstMatch'
import setCursor from '../../test-helpers/setCursorFirstMatch'
import composeAlert from '../../util/composeAlert'
import initialState from '../../util/initialState'
import reducerFlow from '../../util/reducerFlow'
import importText from '../importText'
import moveThoughtUp from '../moveThoughtUp'
import newSubthought from '../newSubthought'
import newThought from '../newThought'

it('move within root', () => {
  const steps = [newThought('a'), newThought('b'), moveThoughtUp]

  const stateNew = reducerFlow(steps)(initialState())
  const exported = exportContext(stateNew, [HOME_TOKEN], 'text/plain')

  expect(exported).toBe(`- ${HOME_TOKEN}
  - b
  - a`)
})

it('move within context', () => {
  const steps = [newThought('a'), newSubthought('a1'), newThought('a2'), moveThoughtUp]

  const stateNew = reducerFlow(steps)(initialState())
  const exported = exportContext(stateNew, [HOME_TOKEN], 'text/plain')

  expect(exported).toBe(`- ${HOME_TOKEN}
  - a
    - a2
    - a1`)
})

it('move to prev uncle', () => {
  const steps = [
    newThought('a'),
    newSubthought('a1'),
    newThoughtAtFirstMatch({
      value: 'b',
      at: ['a'],
    }),
    newSubthought('b1'),
    moveThoughtUp,
  ]

  const stateNew = reducerFlow(steps)(initialState())
  const exported = exportContext(stateNew, [HOME_TOKEN], 'text/plain')

  expect(exported).toBe(`- ${HOME_TOKEN}
  - a
    - a1
    - b1
  - b`)
})

it('remove sorting when moving within a context', () => {
  const steps = [
    importText({
      text: `
        - a
          - =sort
            - Alphabetical
          - a1
          - a2
          - a3`,
    }),

    setCursor(['a', 'a3']),
    moveThoughtUp,
  ]

  const stateNew = reducerFlow(steps)(initialState())
  const exported = exportContext(stateNew, [HOME_TOKEN], 'text/plain')

  expect(exported).toBe(`- ${HOME_TOKEN}
  - a
    - a1
    - a3
    - a2`)
})

it('preserve sorting when moving the first thought in a context to the previous uncle', () => {
  const steps = [
    importText({
      text: `
        - x
          - =sort
            - Alphabetical
          - c
        - y
          - b
          - d`,
    }),

    setCursor(['y', 'b']),
    moveThoughtUp,
  ]

  const stateNew = reducerFlow(steps)(initialState())
  const exported = exportContext(stateNew, [HOME_TOKEN], 'text/plain')

  expect(exported).toBe(`- ${HOME_TOKEN}
  - x
    - =sort
      - Alphabetical
    - b
    - c
  - y
    - d`)
})

it('move descendants', () => {
  const steps = [
    newThought('a'),
    newSubthought('a1'),
    newSubthought('a1.1'),
    newThoughtAtFirstMatch({
      value: 'b',
      at: ['a'],
    }),
    newSubthought('b1'),
    newSubthought('b1.1'),
    setCursor(['b']),
    moveThoughtUp,
  ]

  const stateNew = reducerFlow(steps)(initialState())
  const exported = exportContext(stateNew, [HOME_TOKEN], 'text/plain')

  expect(exported).toBe(`- ${HOME_TOKEN}
  - b
    - b1
      - b1.1
  - a
    - a1
      - a1.1`)
})

it('trying to move last thought of root should do nothing', () => {
  const steps = [newThought('a'), newThought('b'), setCursor(['a']), moveThoughtUp]

  const stateNew = reducerFlow(steps)(initialState())
  const exported = exportContext(stateNew, [HOME_TOKEN], 'text/plain')

  expect(exported).toBe(`- ${HOME_TOKEN}
  - a
  - b`)
})

it('trying to move first thought of context with no prev uncle should do nothing', () => {
  const steps = [newThought('a'), newThought('b'), newSubthought('b1'), newSubthought('b1.1'), moveThoughtUp]

  const stateNew = reducerFlow(steps)(initialState())
  const exported = exportContext(stateNew, [HOME_TOKEN], 'text/plain')

  expect(exported).toBe(`- ${HOME_TOKEN}
  - a
  - b
    - b1
      - b1.1`)
})

it('do nothing when there is no cursor', () => {
  const steps = [newThought('a'), newThought('b'), setCursor(null), moveThoughtUp]

  const stateNew = reducerFlow(steps)(initialState())
  const exported = exportContext(stateNew, [HOME_TOKEN], 'text/plain')

  expect(exported).toBe(`- ${HOME_TOKEN}
  - a
  - b`)
})

it('move cursor thought should update cursor', () => {
  const steps = [newThought('a'), newSubthought('a1'), newThought('a2'), moveThoughtUp]

  const stateNew = reducerFlow(steps)(initialState())

  expectPathToEqual(stateNew, stateNew.cursor, ['a', 'a2'])
})

it.each([
  {
    attribute: '=readonly',
    on: 'thought',
    message: composeAlert`"${{ thought: 'a child thought far longer than sixteen characters' }}" is read-only and cannot be moved.`,
  },
  {
    attribute: '=immovable',
    on: 'thought',
    message: composeAlert`"${{ thought: 'a child thought far longer than sixteen characters' }}" is immovable.`,
  },
  {
    attribute: '=readonly',
    on: 'parent',
    message: composeAlert`Subthoughts of "${{ thought: 'a parent thought far longer than sixteen characters' }}" are read-only and cannot be moved.`,
  },
  {
    attribute: '=immovable',
    on: 'parent',
    message: composeAlert`Subthoughts of "${{ thought: 'a parent thought far longer than sixteen characters' }}" are immovable.`,
  },
])('keeps the thought whole in the alert when the $on has $attribute', ({ attribute, on, message }) => {
  const text =
    on === 'thought'
      ? `
  - a parent thought far longer than sixteen characters
    - a
    - a child thought far longer than sixteen characters
      - ${attribute}
    - b`
      : `
  - a parent thought far longer than sixteen characters
    - ${attribute}
    - a
    - a child thought far longer than sixteen characters
    - b`

  const stateNew = reducerFlow([
    importText({ text }),
    setCursor([
      'a parent thought far longer than sixteen characters',
      'a child thought far longer than sixteen characters',
    ]),
    moveThoughtUp,
  ])(initialState())

  expect(stateNew.alert?.value).toEqual(message)
})
