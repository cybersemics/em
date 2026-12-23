import { importTextActionCreator as importText } from '../../actions/importText'
import { executeCommand, executeCommandWithMulticursor } from '../../commands'
import { HOME_TOKEN } from '../../constants'
import exportContext from '../../selectors/exportContext'
import store from '../../stores/app'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import pinDescendantsCommand from '../pinDescendants'

beforeEach(initStore)

it('toggle on when there is no =descendants attribute', () => {
  // import thoughts
  store.dispatch([
    importText({
      text: `
        - a
          - b
            - c
              - d
          - e
            - f
    `,
    }),
    setCursor(['a']),
  ])

  executeCommand(pinDescendantsCommand, { store })

  const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
  expect(exported).toEqual(`- ${HOME_TOKEN}
  - a
    - =descendants
      - =pin
        - true
    - b
      - c
        - d
    - e
      - f`)
})

it('toggle on when there is an unrelated =descendants attribute', () => {
  store.dispatch([
    importText({
      text: `
        - a
          - =descendants
            - =test
          - b
            - c
              - d
    `,
    }),
    setCursor(['a']),
  ])

  executeCommand(pinDescendantsCommand, { store })

  const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
  expect(exported).toEqual(`- ${HOME_TOKEN}
  - a
    - =descendants
      - =test
      - =pin
    - b
      - c
        - d`)
})

it('toggle on when =descendants/=pin is false', () => {
  store.dispatch([
    importText({
      text: `
        - a
          - =descendants
            - =pin
              - false
          - b
            - c
              - d
    `,
    }),
    setCursor(['a']),
  ])

  executeCommand(pinDescendantsCommand, { store })

  const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
  expect(exported).toEqual(`- ${HOME_TOKEN}
  - a
    - =descendants
      - =pin
        - true
    - b
      - c
        - d`)
})

it('remove =descendants when toggling off from =pin/true', () => {
  store.dispatch([
    importText({
      text: `
        - a
          - =descendants
            - =pin
              - true
          - b
            - c
              - d
    `,
    }),
    setCursor(['a']),
  ])

  executeCommand(pinDescendantsCommand, { store })

  const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
  expect(exported).toEqual(`- ${HOME_TOKEN}
  - a
    - b
      - c
        - d`)
})

it('remove =descendants when toggling off from =pin', () => {
  store.dispatch([
    importText({
      text: `
        - a
          - =descendants
            - =pin
          - b
            - c
              - d
    `,
    }),
    setCursor(['a']),
  ])

  executeCommand(pinDescendantsCommand, { store })

  const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
  expect(exported).toEqual(`- ${HOME_TOKEN}
  - a
    - b
      - c
        - d`)
})

it('preserve unrelated =descendants attributes when toggling off', () => {
  store.dispatch([
    importText({
      text: `
        - a
          - =descendants
            - =test
            - =pin
          - b
            - c
              - d
    `,
    }),
    setCursor(['a']),
  ])

  executeCommand(pinDescendantsCommand, { store })

  const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
  expect(exported).toEqual(`- ${HOME_TOKEN}
  - a
    - =descendants
      - =test
    - b
      - c
        - d`)
})

// https://github.com/cybersemics/em/issues/6653
describe('multicursor', () => {
  it('pins only the thoughts whose descendants are not pinned when some of the selected thoughts have pinned descendants', () => {
    store.dispatch([
      importText({
        text: `
            - a
              - =descendants
                - =pin
              - b
            - c
              - d
          `,
      }),
      setCursor(['a']),
      addMulticursor(['a']),
      addMulticursor(['c']),
    ])

    executeCommandWithMulticursor(pinDescendantsCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - a
    - =descendants
      - =pin
    - b
  - c
    - =descendants
      - =pin
        - true
    - d`)
    expect(store.getState().alert?.value).toBe('Pinned descendants of 1 thought.')
  })

  it('unpins the descendants of all of the selected thoughts when they are all pinned', () => {
    store.dispatch([
      importText({
        text: `
            - a
              - =descendants
                - =pin
              - b
            - c
              - =descendants
                - =pin
              - d
          `,
      }),
      setCursor(['a']),
      addMulticursor(['a']),
      addMulticursor(['c']),
    ])

    executeCommandWithMulticursor(pinDescendantsCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - a
    - b
  - c
    - d`)
    expect(store.getState().alert?.value).toBe('Unpinned descendants of 2 thoughts.')
  })

  it('is not active when the descendants of the cursor are pinned but those of another selected thought are not', () => {
    store.dispatch([
      importText({
        text: `
            - a
              - =descendants
                - =pin
              - b
            - c
              - d
          `,
      }),
      setCursor(['a']),
      addMulticursor(['a']),
      addMulticursor(['c']),
    ])

    expect(pinDescendantsCommand.isActive(store.getState())).toBe(false)
  })

  it('is active when the descendants of all of the selected thoughts are pinned', () => {
    store.dispatch([
      importText({
        text: `
            - a
              - =descendants
                - =pin
              - b
            - c
              - =descendants
                - =pin
              - d
          `,
      }),
      setCursor(['a']),
      addMulticursor(['a']),
      addMulticursor(['c']),
    ])

    expect(pinDescendantsCommand.isActive(store.getState())).toBe(true)
  })
})
