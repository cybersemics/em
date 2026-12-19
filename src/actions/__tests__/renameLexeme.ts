import { alertActionCreator as alert } from '../../actions/alert'
import { importTextActionCreator as importText } from '../../actions/importText'
import { redoActionCreator } from '../../actions/redo'
import { renameLexemeActionCreator as renameLexeme } from '../../actions/renameLexeme'
import { toggleAttributeActionCreator as toggleAttribute } from '../../actions/toggleAttribute'
import { toggleContextViewActionCreator as toggleContextView } from '../../actions/toggleContextView'
import { undoActionCreator as undo } from '../../actions/undo'
import { HOME_TOKEN } from '../../constants'
import contextToPath from '../../selectors/contextToPath'
import exportContext from '../../selectors/exportContext'
import store from '../../stores/app'
import { editThoughtByContextActionCreator as editThought } from '../../test-helpers/editThoughtByContext'
import initStore from '../../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../../test-helpers/setCursorFirstMatch'

beforeEach(initStore)

/** Edits the cursor thought from oldValue to newValue through the given intermediate values, as typing does, and then ends editing, which is when the Editable dispatches renameLexeme. */
const editAndBlur = (context: string[], values: string[]) => {
  const undoPatchCount = store.getState().undoPatches.length
  values.reduce<string[]>((context, value) => {
    store.dispatch(editThought(context, value))
    return [...context.slice(0, -1), value]
  }, context)
  store.dispatch(
    renameLexeme({
      path: store.getState().cursor!,
      oldValue: context.at(-1)!,
      newValue: values.at(-1)!,
      undoPatchCount,
    }),
  )
}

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
  store.dispatch([importText({ text: birds }), setCursor(['Animals', 'Bird']), toggleContextView()])

  editAndBlur(['Animals', 'Bird'], ['Dove'])

  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Dove
  - Zoo
    - doves
  - Symbols
    - 🕊️ Dove
  - Exclamations
    - Dove!`)
  expect(store.getState().alert).toMatchObject({
    value: 'Renamed 4 thoughts to Dove.',
    undoPatchCount: store.getState().undoPatches.length,
  })
})

it('a single undo restores every renamed thought, including the edits typed into the edited thought', () => {
  store.dispatch([importText({ text: birds }), setCursor(['Animals', 'Bird']), toggleContextView()])

  // deleting and typing are separate undo steps on their own
  editAndBlur(['Animals', 'Bird'], ['B', 'Dove'])

  store.dispatch(undo())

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
  store.dispatch([importText({ text: birds }), setCursor(['Animals', 'Bird']), toggleContextView()])

  editAndBlur(['Animals', 'Bird'], ['Dove'])
  store.dispatch(editThought(['Animals', 'Dove'], 'Doves'))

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
    toggleContextView(),
  ])

  editAndBlur(['a', 'cat'], ['dog'])

  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - a
    - dog
  - b
    - DOGS
  - c
    - Dog`)
})

it('only the edited thought changes when its context view is closed', () => {
  // the alert is not reset between tests
  store.dispatch([alert(null), importText({ text: birds }), setCursor(['Animals', 'Bird'])])

  editAndBlur(['Animals', 'Bird'], ['Dove'])

  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Dove
  - Zoo
    - birds
  - Symbols
    - 🕊️ Bird
  - Exclamations
    - Bird!`)
  expect(store.getState().alert).toBeFalsy()
})

it('does not rename other thoughts when only the punctuation of the edited thought changes', () => {
  // the alert is not reset between tests
  store.dispatch([alert(null), importText({ text: birds }), setCursor(['Animals', 'Bird']), toggleContextView()])

  editAndBlur(['Animals', 'Bird'], ['Bird?'])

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
      toggleContextView(),
    ])

    editAndBlur(['a', oldValue], [newValue])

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
    store.dispatch([importText({ text: birds }), setCursor(['Animals', 'Bird']), toggleContextView()])

    editAndBlur(['Animals', 'Bird'], ['bird'])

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

  it.each([
    { description: 'reverted to the original value before editing ended', values: ['Dove', 'Bird'] },
    { description: 'cleared', values: [''] },
  ])('does nothing when the thought is $description', ({ values }) => {
    store.dispatch([alert(null), importText({ text: birds }), setCursor(['Animals', 'Bird']), toggleContextView()])

    editAndBlur(['Animals', 'Bird'], values)

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toContain('- 🕊️ Bird')
    expect(store.getState().alert).toBeFalsy()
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
      toggleContextView(),
    ])

    editAndBlur(['a', '=pin'], ['=pinned'])

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toContain(`  - b
    - =pin`)
    expect(store.getState().alert).toBeFalsy()
  })

  it('does nothing when the context view of a different thought is open', () => {
    store.dispatch([
      alert(null),
      importText({ text: birds }),
      setCursor(['Zoo', 'birds']),
      toggleContextView(),
      setCursor(['Animals', 'Bird']),
    ])

    editAndBlur(['Animals', 'Bird'], ['Dove'])

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toContain('- birds')
    expect(store.getState().alert).toBeFalsy()
  })

  it('does nothing when the context view is closed before editing ends', () => {
    store.dispatch([alert(null), importText({ text: birds }), setCursor(['Animals', 'Bird']), toggleContextView()])
    const undoPatchCount = store.getState().undoPatches.length
    store.dispatch([editThought(['Animals', 'Bird'], 'Dove'), toggleContextView()])

    store.dispatch(renameLexeme({ path: store.getState().cursor!, oldValue: 'Bird', newValue: 'Dove', undoPatchCount }))

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toContain('- birds')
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
      toggleContextView(),
    ])

    editAndBlur(['Animals', 'Bird'], ['Dove'])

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
      toggleContextView(),
    ])

    editAndBlur(['Animals', 'Bird'], ['Dove'])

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
      toggleContextView(),
    ])

    editAndBlur(['Animals', 'Bird'], ['Dove'])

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
      toggleContextView(),
    ])

    editAndBlur(['Animals', 'Bird'], ['Dove'])

    expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toBe(`- ${HOME_TOKEN}
  - Animals
    - Dove
  - Zoo
    - doves
    - doves`)
  })
})

describe('undo history', () => {
  it('the rename is its own undo step when something other than editing happened while editing', () => {
    store.dispatch([importText({ text: birds }), setCursor(['Animals', 'Bird']), toggleContextView()])
    const undoPatchCount = store.getState().undoPatches.length
    store.dispatch(editThought(['Animals', 'Bird'], 'Dove'))
    // pin Zoo while editing
    store.dispatch((dispatch, getState) =>
      dispatch(toggleAttribute({ path: contextToPath(getState(), ['Zoo'])!, values: ['=pin'] })),
    )
    store.dispatch(
      renameLexeme({
        path: store.getState().cursor!,
        oldValue: 'Bird',
        newValue: 'Dove',
        undoPatchCount,
      }),
    )

    store.dispatch(undo())

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toContain('- birds')
    expect(exported).toContain('- Dove')
    expect(exported).toContain(`  - Zoo
    - =pin`)
  })

  it('redo renames every thought again', () => {
    store.dispatch([importText({ text: birds }), setCursor(['Animals', 'Bird']), toggleContextView()])
    editAndBlur(['Animals', 'Bird'], ['B', 'Dove'])

    store.dispatch([undo(), redoActionCreator()])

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
    store.dispatch([importText({ text: birds }), setCursor(['Animals', 'Bird']), toggleContextView()])
    editAndBlur(['Animals', 'Bird'], ['Dove'])
    editAndBlur(['Animals', 'Dove'], ['Wren'])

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
  store.dispatch([importText({ text: birds }), setCursor(['Animals', 'Bird']), toggleContextView()])

  editAndBlur(['Animals', 'Bird'], ['<b>Do</b>ve'])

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
    toggleContextView(),
  ])

  // the value as it is stored when the user types "<Dove>"
  editAndBlur(['Animals', 'Bird'], ['&lt;Dove&gt;'])

  expect(exportContext(store.getState(), [HOME_TOKEN], 'text/plain')).toContain(`  - Zoo
    - doves`)
  expect(store.getState().alert?.value).toBe('Renamed 2 thoughts to <Dove>.')
})
