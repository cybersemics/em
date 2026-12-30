import importText from '../../actions/importText'
import toggleContextView from '../../actions/toggleContextView'
import addMulticursor from '../../test-helpers/addMulticursorAtFirstMatch'
import setCursor from '../../test-helpers/setCursorFirstMatch'
import initialState from '../../util/initialState'
import reducerFlow from '../../util/reducerFlow'
import isAllSelected from '../isAllSelected'

describe('isAllSelected', () => {
  const text = `
    - a
      - m
        - x
        - y
        - z
    - b
      - m
        - t
        - u
        - v
  `

  it('returns true when all contexts at the cursor level are selected in a context view', () => {
    const state = reducerFlow([
      importText({ text }),
      setCursor(['a', 'm']),
      toggleContextView,
      setCursor(['a', 'm', 'a']),
      addMulticursor(['a', 'm', 'a']),
      addMulticursor(['a', 'm', 'b']),
    ])(initialState())

    expect(isAllSelected(state)).toBe(true)
  })

  it('returns false when only some child thoughts are selected in a context view', () => {
    const state = reducerFlow([
      importText({ text }),
      setCursor(['a', 'm']),
      toggleContextView,
      setCursor(['a', 'm', 'a']),
      addMulticursor(['a', 'm', 'a', 'x']),
      addMulticursor(['a', 'm', 'a', 'y']),
    ])(initialState())

    expect(isAllSelected(state)).toBe(false)
  })

  // https://github.com/cybersemics/em/issues/6412
  it('returns true when all siblings of the selected thoughts are selected and the cursor is on their parent', () => {
    const state = reducerFlow([
      importText({ text }),
      setCursor(['a', 'm']),
      addMulticursor(['a', 'm', 'x']),
      addMulticursor(['a', 'm', 'y']),
      addMulticursor(['a', 'm', 'z']),
    ])(initialState())

    expect(isAllSelected(state)).toBe(true)
  })
})
