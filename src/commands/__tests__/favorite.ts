import { addAllMulticursorActionCreator as addAllMulticursor } from '../../actions/addAllMulticursor'
import { importTextActionCreator as importText } from '../../actions/importText'
import { newThoughtActionCreator as newThought } from '../../actions/newThought'
import { executeCommand, executeCommandWithMulticursor } from '../../commands'
import { HOME_TOKEN } from '../../constants'
import exportContext from '../../selectors/exportContext'
import store from '../../stores/app'
import { addMulticursorAtFirstMatchActionCreator as addMulticursor } from '../../test-helpers/addMulticursorAtFirstMatch'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'
import favorite from '../favorite'

beforeEach(initStore)

describe('favorite', () => {
  it('adds a thought to favorites', () => {
    store.dispatch([newThought({ value: 'A' }), setCursor(['A'])])

    executeCommand(favorite, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    const expectedOutput = `- ${HOME_TOKEN}
  - A
    - =favorite`

    expect(exported).toEqual(expectedOutput)
  })

  it('removes a thought from favorites', () => {
    store.dispatch([
      importText({
        text: `
          - A
            - =favorite
        `,
      }),
      setCursor(['A']),
    ])

    executeCommand(favorite, { store })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    const expectedOutput = `- ${HOME_TOKEN}
  - A`

    expect(exported).toEqual(expectedOutput)
  })

  // https://github.com/cybersemics/em/issues/5856
  it('names an empty thought as empty thought when adding it to favorites', () => {
    store.dispatch(newThought({ value: '' }))

    executeCommand(favorite, { store })

    expect(store.getState().alert?.value).toBe('Added empty thought to favorites')
  })

  // https://github.com/cybersemics/em/issues/5856
  it('names an empty thought as empty thought when removing it from favorites', () => {
    store.dispatch([
      importText({
        text: `
          - 
            - =favorite
        `,
      }),
      setCursor(['']),
    ])

    executeCommand(favorite, { store })

    expect(store.getState().alert?.value).toBe('Removed empty thought from favorites')
  })

  describe('multicursor', () => {
    it('adds multiple thoughts to favorites', async () => {
      store.dispatch([
        importText({
          text: `
            - A
            - B
            - C
          `,
        }),
        setCursor(['A']),
        addMulticursor(['A']),
        addMulticursor(['B']),
      ])

      executeCommandWithMulticursor(favorite, { store })

      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
      const expectedOutput = `- ${HOME_TOKEN}
  - A
    - =favorite
  - B
    - =favorite
  - C`

      expect(exported).toEqual(expectedOutput)
    })

    it('removes multiple thoughts from favorites', async () => {
      store.dispatch([
        importText({
          text: `
            - A
              - =favorite
            - B
              - =favorite
            - C
              - =favorite
          `,
        }),
        setCursor(['A']),
        addMulticursor(['A']),
        addMulticursor(['B']),
      ])

      executeCommandWithMulticursor(favorite, { store })

      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
      const expectedOutput = `- ${HOME_TOKEN}
  - A
  - B
  - C
    - =favorite`

      expect(exported).toEqual(expectedOutput)
    })

    // https://github.com/cybersemics/em/issues/3719
    it('adds only the thoughts that are not favorites when some of the selected thoughts are favorites', () => {
      store.dispatch([
        importText({
          text: `
            - A
              - =favorite
            - B
            - C
          `,
        }),
        setCursor(['A']),
        addAllMulticursor(),
      ])

      executeCommandWithMulticursor(favorite, { store })

      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
      const expectedOutput = `- ${HOME_TOKEN}
  - A
    - =favorite
  - B
    - =favorite
  - C
    - =favorite`

      expect(exported).toEqual(expectedOutput)
      expect(store.getState().alert?.value).toBe('Added 2 thoughts to favorites.')
    })

    it('removes all of the selected thoughts when they are all favorites', () => {
      store.dispatch([
        importText({
          text: `
            - A
              - =favorite
            - B
              - =favorite
            - C
              - =favorite
          `,
        }),
        setCursor(['A']),
        addAllMulticursor(),
      ])

      executeCommandWithMulticursor(favorite, { store })

      const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
      const expectedOutput = `- ${HOME_TOKEN}
  - A
  - B
  - C`

      expect(exported).toEqual(expectedOutput)
      expect(store.getState().alert?.value).toBe('Removed 3 thoughts from favorites.')
    })

    it('is not active when the cursor is a favorite but another selected thought is not', () => {
      store.dispatch([
        importText({
          text: `
            - A
              - =favorite
            - B
          `,
        }),
        setCursor(['A']),
        addAllMulticursor(),
      ])

      expect(favorite.isActive(store.getState())).toBe(false)
    })

    it('is active when all of the selected thoughts are favorites', () => {
      store.dispatch([
        importText({
          text: `
            - A
              - =favorite
            - B
              - =favorite
          `,
        }),
        setCursor(['A']),
        addAllMulticursor(),
      ])

      expect(favorite.isActive(store.getState())).toBe(true)
    })
  })
})
