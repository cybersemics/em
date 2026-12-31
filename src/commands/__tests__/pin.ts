import { importTextActionCreator as importText } from '../../actions/importText'
import { executeCommand, executeCommandWithMulticursor } from '../../commands'
import { HOME_TOKEN } from '../../constants'
import exportContext from '../../selectors/exportContext'
import store from '../../stores/app'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import pinCommand from '../pin'

beforeEach(initStore)

it('toggle on when there is no =pin attribute', () => {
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
            - g
    `,
    }),
    setCursor(['a', 'b']),
  ])

  executeCommand(pinCommand, { store })

  const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
  expect(exported).toEqual(`- ${HOME_TOKEN}
  - a
    - b
      - =pin
      - c
      - d
    - e
      - f
      - g`)
})

it('toggle on when =pin/false', () => {
  // import thoughts
  store.dispatch([
    importText({
      text: `
        - a
          - b
            - =pin
              - false
            - c
            - d
          - e
            - f
            - g
    `,
    }),
    setCursor(['a', 'b']),
  ])

  executeCommand(pinCommand, { store })

  const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
  expect(exported).toEqual(`- ${HOME_TOKEN}
  - a
    - b
      - =pin
        - true
      - c
      - d
    - e
      - f
      - g`)
})

it('remove =pin when toggling off', () => {
  // import thoughts
  store.dispatch([
    importText({
      text: `
        - a
          - b
            - =pin
            - c
            - d
          - e
            - f
            - g
    `,
    }),
    setCursor(['a', 'b']),
  ])

  executeCommand(pinCommand, { store })

  const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
  expect(exported).toEqual(`- ${HOME_TOKEN}
  - a
    - b
      - c
      - d
    - e
      - f
      - g`)
})

it('remove =pin/true when toggling off', () => {
  store.dispatch([
    importText({
      text: `
        - a
          - b
            - =pin
              - true
            - c
            - d
          - e
            - f
            - g
    `,
    }),
    setCursor(['a', 'b']),
  ])

  executeCommand(pinCommand, { store })

  const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
  expect(exported).toEqual(`- ${HOME_TOKEN}
  - a
    - b
      - c
      - d
    - e
      - f
      - g`)
})

describe('multicursor', () => {
  it('pins multiple thoughts', async () => {
    store.dispatch([
      importText({
        text: `
            - a
              - b
              - c
            - d
              - e
              - f
            - g
              - h
              - i
          `,
      }),
      setCursor(['a', 'b']),
      addMulticursor(['a', 'b']),
      addMulticursor(['d', 'e']),
      addMulticursor(['g']),
    ])

    executeCommandWithMulticursor(pinCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - a
    - b
      - =pin
    - c
  - d
    - e
      - =pin
    - f
  - g
    - =pin
    - h
    - i`)
  })

  // https://github.com/cybersemics/em/issues/6653
  it('pins only the thoughts that are not pinned when some of the selected thoughts are pinned', () => {
    store.dispatch([
      importText({
        text: `
            - a
              - =pin
              - b
              - c
            - d
              - e
              - f
            - g
              - =pin
              - h
              - i
          `,
      }),
      setCursor(['a']),
      addMulticursor(['a']),
      addMulticursor(['d', 'e']),
      addMulticursor(['g']),
    ])

    executeCommandWithMulticursor(pinCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - a
    - =pin
    - b
    - c
  - d
    - e
      - =pin
    - f
  - g
    - =pin
    - h
    - i`)
    expect(store.getState().alert?.value).toBe('Pinned 1 thought.')
  })

  it('pins thoughts at different levels', async () => {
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
      addMulticursor(['a']),
      addMulticursor(['a', 'b', 'c']),
      addMulticursor(['d', 'e']),
    ])

    executeCommandWithMulticursor(pinCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - a
    - =pin
    - b
      - c
        - =pin
  - d
    - e
      - =pin
  - f`)
  })

  // https://github.com/cybersemics/em/issues/6653
  it('unpins all of the selected thoughts when they are all pinned', () => {
    store.dispatch([
      importText({
        text: `
            - a
              - =pin
                - true
              - b
            - c
              - =pin
              - d
          `,
      }),
      setCursor(['a']),
      addMulticursor(['a']),
      addMulticursor(['c']),
    ])

    executeCommandWithMulticursor(pinCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - a
    - b
  - c
    - d`)
    expect(store.getState().alert?.value).toBe('Unpinned 2 thoughts.')
  })

  it('is not active when the cursor is pinned but another selected thought is not', () => {
    store.dispatch([
      importText({
        text: `
            - a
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

    expect(pinCommand.isActive(store.getState())).toBe(false)
  })

  it('is active when all of the selected thoughts are pinned', () => {
    store.dispatch([
      importText({
        text: `
            - a
              - =pin
              - b
            - c
              - =pin
              - d
          `,
      }),
      setCursor(['a']),
      addMulticursor(['a']),
      addMulticursor(['c']),
    ])

    expect(pinCommand.isActive(store.getState())).toBe(true)
  })

  it('handles nested thoughts correctly', async () => {
    store.dispatch([
      importText({
        text: `
            - a
              - b
                - c
              - d
            - e
              - f
                - g
          `,
      }),
      setCursor(['a', 'b']),
      addMulticursor(['a', 'b']),
      addMulticursor(['a', 'd']),
      addMulticursor(['e', 'f', 'g']),
    ])

    executeCommandWithMulticursor(pinCommand, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - a
    - b
      - =pin
      - c
    - d
      - =pin
  - e
    - f
      - g
        - =pin`)
  })
})
