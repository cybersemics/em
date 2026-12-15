import importText from '../../actions/importText'
import indent from '../../actions/indent'
import newSubthought from '../../actions/newSubthought'
import newThought from '../../actions/newThought'
import toggleContextView from '../../actions/toggleContextView'
import { HOME_TOKEN } from '../../constants'
import contextToPath from '../../selectors/contextToPath'
import exportContext from '../../selectors/exportContext'
import setCursor from '../../test-helpers/setCursorFirstMatch'
import composeAlert from '../../util/composeAlert'
import initialState from '../../util/initialState'
import reducerFlow from '../../util/reducerFlow'

it('indent within root', () => {
  const steps = [newThought('a'), newThought('b'), indent]

  const stateNew = reducerFlow(steps)(initialState())
  const exported = exportContext(stateNew, [HOME_TOKEN], 'text/plain')

  expect(exported).toBe(`- ${HOME_TOKEN}
  - a
    - b`)
})

it('indent with no cursor should do nothing ', () => {
  const steps = [newThought('a'), newThought('b'), setCursor(null), indent]

  const stateNew = reducerFlow(steps)(initialState())
  const exported = exportContext(stateNew, [HOME_TOKEN], 'text/plain')

  expect(exported).toBe(`- ${HOME_TOKEN}
  - a
  - b`)
})

it('indent fully indented thought should do nothing ', () => {
  const steps = [newThought('a'), newSubthought('b'), indent]

  const stateNew = reducerFlow(steps)(initialState())
  const exported = exportContext(stateNew, [HOME_TOKEN], 'text/plain')

  expect(exported).toBe(`- ${HOME_TOKEN}
  - a
    - b`)
})

it('indent within context', () => {
  const steps = [newThought('a'), newSubthought('a1'), newThought('a2'), indent]

  const stateNew = reducerFlow(steps)(initialState())
  const exported = exportContext(stateNew, [HOME_TOKEN], 'text/plain')

  expect(exported).toBe(`- ${HOME_TOKEN}
  - a
    - a1
      - a2`)
})

it('indent on cursor thought should update cursor', () => {
  const steps = [newThought('a'), newSubthought('a1'), newThought('a2'), indent]

  const stateNew = reducerFlow(steps)(initialState())

  expect(stateNew.cursor).toMatchObject(contextToPath(stateNew, ['a', 'a1', 'a2'])!)
})

it('indent context should do nothing', () => {
  const text = `
      - a
        - m
          - x
      - b
        - m
          - y
    `
  const steps = [importText({ text }), setCursor(['a', 'm']), toggleContextView, setCursor(['a', 'm', 'b']), indent]

  const stateNew = reducerFlow(steps)(initialState())
  const exported = exportContext(stateNew, [HOME_TOKEN], 'text/plain')

  expect(exported).toBe(`- ${HOME_TOKEN}
  - a
    - m
      - x
  - b
    - m
      - y`)
})

it('names formatted thoughts as visible text in the read-only alert', () => {
  const text = `
  - <b>parent</b>
    - =readonly
    - a
    - <i>&lt;b&gt;</i>`

  const steps = [importText({ text }), setCursor(['<b>parent</b>', '<i>&lt;b&gt;</i>']), indent]

  const stateNew = reducerFlow(steps)(initialState())

  expect(stateNew.alert?.value).toEqual(
    composeAlert`"${{ thought: '<b>parent</b>' }}" is read-only so "${{ thought: '<i>&lt;b&gt;</i>' }}" may not be indented.`,
  )
})

it('indent empty thought to the end of a sorted context', () => {
  const text = `
    - a
      - =sort
        - Alphabetical
      - b
      - c
      - d
  `
  const steps = [importText({ text }), setCursor(['a']), newThought({ value: '' }), indent]

  const stateNew = reducerFlow(steps)(initialState())
  const exported = exportContext(stateNew, [HOME_TOKEN], 'text/plain')

  expect(exported).toBe(`- ${HOME_TOKEN}
  - a
    - =sort
      - Alphabetical
    - b
    - c
    - d
    - ${''}`)
})

it.each([
  { attribute: '=readonly', restriction: 'read-only' },
  { attribute: '=uneditable', restriction: 'unextendable' },
])('keeps both thoughts whole in the $restriction alert when indenting', ({ attribute, restriction }) => {
  const text = `
  - a parent thought far longer than sixteen characters
    - ${attribute}
    - b
    - a child thought far longer than sixteen characters`

  const stateNew = reducerFlow([
    importText({ text }),
    setCursor([
      'a parent thought far longer than sixteen characters',
      'a child thought far longer than sixteen characters',
    ]),
    indent,
  ])(initialState())

  expect(stateNew.alert?.value).toEqual(
    composeAlert`"${{ thought: 'a parent thought far longer than sixteen characters' }}" is ${restriction} so "${{ thought: 'a child thought far longer than sixteen characters' }}" may not be indented.`,
  )
})
