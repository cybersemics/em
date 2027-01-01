import SimplePath from '../../@types/SimplePath'
import Thunk from '../../@types/Thunk'
import { alertActionCreator as alert } from '../../actions/alert'
import { importTextActionCreator as importText } from '../../actions/importText'
import { redoActionCreator } from '../../actions/redo'
import { renameLexemeActionCreator as renameLexeme } from '../../actions/renameLexeme'
import { toggleUserSettingActionCreator as toggleUserSetting } from '../../actions/toggleUserSetting'
import { undoActionCreator as undo } from '../../actions/undo'
import { HOME_TOKEN, Settings } from '../../constants'
import exportContext from '../../selectors/exportContext'
import getUserSetting from '../../selectors/getUserSetting'
import store from '../../stores/app'
import { editThoughtByContextActionCreator as editThought } from '../../test-helpers/editThoughtByContext'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'

beforeEach(initStore)

/** Renames the cursor thought. */
const rename =
  (newValue: string): Thunk =>
  (dispatch, getState) =>
    dispatch(renameLexeme({ newValue, path: getState().cursor as SimplePath }))

const birds = `
  - Animals
    - Bird
  - Zoo
    - birds
  - Symbols
    - 🕊️ Bird
  - Exclamations
    - Bird!
`

it('renames every thought that shares the Lexeme, keeping each one’s plurality, emoji and punctuation', () => {
  store.dispatch([importText({ text: birds }), setCursor(['Animals', 'Bird']), rename('Dove')])

  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Dove
  - Zoo
    - doves
  - Symbols
    - 🕊️ Dove
  - Exclamations
    - Dove!`)
  expect(store.getState().alert?.value).toBe('Renamed 4 thoughts to Dove.')
})

it('shortens a long new value in the alert and the undo label', () => {
  store.dispatch([
    importText({ text: birds }),
    setCursor(['Animals', 'Bird']),
    rename('Lorem ipsum dolor sit amet, consectetur adipiscing elit'),
  ])

  expect(store.getState().alert?.value).toBe('Renamed 4 thoughts to Lorem ipsum do...')
  expect(store.getState().undoPatches.at(-1)?.metadata.label).toBe('Renamed 4 thoughts to Lorem ipsum do...')
})

it('a single undo restores every renamed thought', () => {
  store.dispatch([importText({ text: birds }), setCursor(['Animals', 'Bird']), rename('Dove'), undo()])

  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Bird
  - Zoo
    - birds
  - Symbols
    - 🕊️ Bird
  - Exclamations
    - Bird!`)
})

it('an edit after the rename is a separate undo step', () => {
  store.dispatch([
    importText({ text: birds }),
    setCursor(['Animals', 'Bird']),
    rename('Dove'),
    editThought(['Animals', 'Dove'], 'Doves'),
    undo(),
  ])

  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Dove
  - Zoo
    - doves
  - Symbols
    - 🕊️ Dove
  - Exclamations
    - Dove!`)
})

it('keeps the letter case of each variation where it differs from the edited thought', () => {
  store.dispatch([
    importText({
      text: `
        - a
          - cat
        - b
          - CATS
        - c
          - Cat
      `,
    }),
    setCursor(['a', 'cat']),
    rename('dog'),
  ])

  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
    - dog
  - b
    - DOGS
  - c
    - Dog`)
})

it('does not rename other thoughts when only the punctuation of the edited thought changes', () => {
  // the alert is not reset between tests
  store.dispatch([alert(null), importText({ text: birds }), setCursor(['Animals', 'Bird']), rename('Bird?')])

  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Bird?
  - Zoo
    - birds
  - Symbols
    - 🕊️ Bird
  - Exclamations
    - Bird!`)
  expect(store.getState().alert).toBeFalsy()
})

describe('variations', () => {
  it.each<{ description: string; oldValue: string; newValue: string; others: string[]; expected: string[] }>([
    {
      description: 'plural edited thought',
      oldValue: 'Birds',
      newValue: 'Doves',
      others: ['Bird'],
      expected: ['Dove'],
    },
    { description: 'all caps', oldValue: 'Bird', newValue: 'Dove', others: ['BIRD'], expected: ['DOVE'] },
    {
      description: 'new value typed in caps',
      oldValue: 'bird',
      newValue: 'DOVE',
      others: ['Bird', 'birds'],
      expected: ['Dove', 'DOVES'],
    },
    {
      description: 'multiple words',
      oldValue: 'New York',
      newValue: 'Big Apple',
      others: ['new york', 'NEW YORK'],
      expected: ['big apple', 'BIG APPLE'],
    },
    {
      description: 'leading and trailing emoji and punctuation',
      oldValue: 'Bird',
      newValue: 'Dove',
      others: ['(Bird)', '🐦 Bird 🐦', '"Bird."'],
      expected: ['(Dove)', '🐦 Dove 🐦', '"Dove."'],
    },
    {
      description: 'formatting',
      oldValue: 'Bird',
      newValue: 'Dove',
      others: ['<b>Bird</b>'],
      // plain text export writes bold as markdown
      expected: ['**Dove**'],
    },
    {
      description: 'punctuation of the edited thought is its own',
      oldValue: 'Bird!',
      newValue: 'Dove!',
      others: ['Bird'],
      expected: ['Dove'],
    },
    { description: 'irregular plural', oldValue: 'mouse', newValue: 'rat', others: ['mice'], expected: ['rats'] },
    {
      description: 'plural that would be a different Lexeme',
      oldValue: 'Bird',
      newValue: 'Blue titmouse',
      others: ['birds'],
      expected: ['blue titmouse'],
    },
    { description: 'diacritics', oldValue: 'cafe', newValue: 'bar', others: ['Café'], expected: ['Bar'] },
    {
      description: 'hyphenation',
      oldValue: 'birdwatch',
      newValue: 'birding',
      others: ['bird-watch'],
      expected: ['birding'],
    },
    { description: 'mixed case', oldValue: 'iphone', newValue: 'ipad', others: ['iPhone'], expected: ['ipad'] },
    {
      description: 'new value typed as a plural',
      oldValue: 'Bird',
      newValue: 'Doves',
      others: ['birds', 'Bird!'],
      expected: ['doves', 'Doves!'],
    },
  ])('$description', ({ oldValue, newValue, others, expected }) => {
    store.dispatch([
      importText({
        text: [`- a`, `  - ${oldValue}`, ...others.flatMap((other, i) => [`- b${i}`, `  - ${other}`])].join('\n'),
      }),
      setCursor(['a', oldValue]),
      rename(newValue),
    ])

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(
      [
        `- ${HOME_TOKEN}`,
        `  - a`,
        `    - ${newValue}`,
        ...expected.flatMap((value, i) => [`  - b${i}`, `    - ${value}`]),
      ].join('\n'),
    )
    expect(store.getState().alert?.value).toBe(
      `Renamed ${others.length + 1} thoughts to ${newValue.replace(/<[^>]*>/g, '')}.`,
    )
  })
})

describe('scope', () => {
  it('a case-only edit renames the other exact copies without editing the edited thought twice', () => {
    store.dispatch([importText({ text: birds }), setCursor(['Animals', 'Bird']), rename('bird')])

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - bird
  - Zoo
    - birds
  - Symbols
    - 🕊️ bird
  - Exclamations
    - bird!`)
    expect(store.getState().alert?.value).toBe('Renamed 3 thoughts to bird.')
  })

  it('edits only the edited thought when it is cleared', () => {
    store.dispatch([alert(null), importText({ text: birds }), setCursor(['Animals', 'Bird']), rename('')])

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - 
  - Zoo
    - birds
  - Symbols
    - 🕊️ Bird
  - Exclamations
    - Bird!`)
    expect(store.getState().alert).toBeFalsy()
  })

  it('does not rename the thought that holds the user settings', () => {
    store.dispatch([
      toggleUserSetting({ key: Settings.hideSuperscripts }),
      importText({
        text: `
          - Settings
          - Phone
            - Settings
        `,
      }),
      setCursor(['Settings']),
      rename('Preferences'),
    ])

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Preferences
  - Phone
    - Preferences`)
    expect(getUserSetting(Settings.hideSuperscripts)(store.getState())).toBe(true)
    expect(store.getState().alert?.value).toBe('Renamed 2 thoughts to Preferences.')
  })

  it('does not rename thoughts that the user cannot edit', () => {
    store.dispatch([
      importText({
        text: `
          - Animals
            - Bird
          - Zoo
            - birds
          - Fixed
            - Bird
              - =readonly
          - Locked
            - Bird
              - =uneditable
          - Limited
            - =options
              - bird
              - cat
            - Bird
        `,
      }),
      setCursor(['Animals', 'Bird']),
      rename('Dove'),
    ])

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Dove
  - Zoo
    - doves
  - Fixed
    - Bird
      - =readonly
  - Locked
    - Bird
      - =uneditable
  - Limited
    - =options
      - bird
      - cat
    - Bird`)
    expect(store.getState().alert?.value).toBe('Renamed 2 thoughts to Dove.')
  })

  it('does not rename metaprogramming attributes', () => {
    store.dispatch([
      alert(null),
      importText({
        text: `
          - a
            - =pin
          - b
            - =pin
        `,
      }),
      setCursor(['a', '=pin']),
      rename('=pinned'),
    ])

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toContain(`  - b
    - =pin`)
    expect(store.getState().alert).toBeFalsy()
  })

  it('renames an archived instance, which the context view lists, but not a note, which it hides', () => {
    store.dispatch([
      importText({
        text: `
          - Animals
            - Bird
          - =archive
            - Bird
          - Zoo
            - =note
              - Bird
        `,
      }),
      setCursor(['Animals', 'Bird']),
      rename('Dove'),
    ])

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Dove
  - =archive
    - Dove
  - Zoo
    - =note
      - Bird`)
    expect(store.getState().alert?.value).toBe('Renamed 2 thoughts to Dove.')
  })

  it('re-sorts a renamed thought in an alphabetically sorted context', () => {
    store.dispatch([
      importText({
        text: `
          - Animals
            - Bird
          - Zoo
            - =sort
              - Alphabetical
            - apple
            - birds
            - cat
        `,
      }),
      setCursor(['Animals', 'Bird']),
      rename('Dove'),
    ])

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Dove
  - Zoo
    - =sort
      - Alphabetical
    - apple
    - cat
    - doves`)
  })

  it('renames a thought into a Lexeme that already exists elsewhere', () => {
    store.dispatch([
      importText({ text: `${birds}\n- Garden\n  - Dove` }),
      setCursor(['Animals', 'Bird']),
      rename('Dove'),
    ])

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toContain(`  - Zoo
    - doves`)
    expect(store.getState().alert?.value).toBe('Renamed 4 thoughts to Dove.')
  })

  // Duplicate siblings are allowed, as they are when a single thought is edited to match its sibling.
  it('renames a thought next to a sibling that already has the new value, leaving duplicate siblings', () => {
    store.dispatch([
      importText({
        text: `
          - Animals
            - Bird
          - Zoo
            - birds
            - doves
        `,
      }),
      setCursor(['Animals', 'Bird']),
      rename('Dove'),
    ])

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Dove
  - Zoo
    - doves
    - doves`)
  })
})

describe('undo history', () => {
  it('labels the undo step with the rename, so that Undo and Redo say what it did', () => {
    store.dispatch([importText({ text: birds }), setCursor(['Animals', 'Bird']), rename('Dove')])

    expect(store.getState().undoPatches.at(-1)?.metadata.label).toBe('Renamed 4 thoughts to Dove')

    store.dispatch(undo())

    expect(store.getState().redoPatches.at(-1)?.metadata.label).toBe('Renamed 4 thoughts to Dove')
  })

  it('redo renames every thought again', () => {
    store.dispatch([
      importText({ text: birds }),
      setCursor(['Animals', 'Bird']),
      rename('Dove'),
      undo(),
      redoActionCreator(),
    ])

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Dove
  - Zoo
    - doves
  - Symbols
    - 🕊️ Dove
  - Exclamations
    - Dove!`)
  })

  it('a second rename is a separate undo step', () => {
    store.dispatch([importText({ text: birds }), setCursor(['Animals', 'Bird']), rename('Dove'), rename('Wren')])

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toContain('- 🕊️ Wren')

    store.dispatch(undo())

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Dove
  - Zoo
    - doves
  - Symbols
    - 🕊️ Dove
  - Exclamations
    - Dove!`)
  })
})

it('does not copy formatting tags inside the new value into the other thoughts', () => {
  store.dispatch([importText({ text: birds }), setCursor(['Animals', 'Bird']), rename('<b>Do</b>ve')])

  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/html')).toContain('<li>doves</li>')
  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toContain(`  - Exclamations
    - Dove!`)
})

it('treats a character entity at the start or end of a value as part of its punctuation', () => {
  store.dispatch([
    importText({
      text: `
        - Animals
          - Bird
        - Zoo
          - birds
      `,
    }),
    setCursor(['Animals', 'Bird']),
    // the value as it is stored when the user types "<Dove>"
    rename('&lt;Dove&gt;'),
  ])

  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toContain(`  - Zoo
    - doves`)
  expect(store.getState().alert?.value).toBe('Renamed 2 thoughts to <Dove>.')
})
