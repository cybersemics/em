import { GestureResponderEvent } from 'react-native'
import { importTextActionCreator as importText } from '../actions/importText'
import {
  beforeInput,
  formatKeyboardShortcut,
  handleGestureEnd,
  handleGestureSegment,
  hashCommand,
  hashKeyDown,
  keyDown,
  parseCommandShortcut,
} from '../commands'
import { HOME_TOKEN } from '../constants'
import type testFlags from '../e2e/testFlags'
import exportContext from '../selectors/exportContext'
import store from '../stores/app'
import initStore from '../test-helpers/initStore'
import { setCursorFirstMatchActionCreator as setCursor } from '../test-helpers/setCursorFirstMatch'

describe('parseCommandShortcut', () => {
  it('parses a space-separated shortcut', () => {
    expect(parseCommandShortcut('cmd option k')).toBe(hashCommand({ key: 'k', meta: true, alt: true }))
  })

  it('is order-independent', () => {
    expect(parseCommandShortcut('option cmd k')).toBe(hashCommand({ key: 'k', meta: true, alt: true }))
  })

  it('is case-insensitive', () => {
    expect(parseCommandShortcut('Cmd Option K')).toBe(hashCommand({ key: 'k', meta: true, alt: true }))
  })

  it('accepts "meta" as a Command/Control synonym', () => {
    expect(parseCommandShortcut('meta option k')).toBe(hashCommand({ key: 'k', meta: true, alt: true }))
  })

  it('accepts "+" as a separator', () => {
    expect(parseCommandShortcut('cmd+option+k')).toBe(hashCommand({ key: 'k', meta: true, alt: true }))
  })

  it('accepts "+" with surrounding spaces as a separator', () => {
    expect(parseCommandShortcut('cmd + option + k')).toBe(hashCommand({ key: 'k', meta: true, alt: true }))
  })

  it('treats all Command synonyms (cmd, command, meta) as META', () => {
    const hash = hashCommand({ key: 'k', meta: true, alt: true })
    expect(parseCommandShortcut('cmd option k')).toBe(hash)
    expect(parseCommandShortcut('command option k')).toBe(hash)
    expect(parseCommandShortcut('meta option k')).toBe(hash)
  })

  it('treats all Option/Alt synonyms as ALT', () => {
    const hash = hashCommand({ key: 'k', meta: true, alt: true })
    expect(parseCommandShortcut('cmd opt k')).toBe(hash)
    expect(parseCommandShortcut('cmd option k')).toBe(hash)
    expect(parseCommandShortcut('cmd alt k')).toBe(hash)
  })

  it('parses the shift modifier', () => {
    expect(parseCommandShortcut('cmd shift h')).toBe(hashCommand({ key: 'h', meta: true, shift: true }))
    expect(parseCommandShortcut('shift alt s')).toBe(hashCommand({ key: 's', alt: true, shift: true }))
  })

  it('parses modifiers regardless of input order', () => {
    expect(parseCommandShortcut('shift option cmd k')).toBe(
      hashCommand({ key: 'k', meta: true, alt: true, shift: true }),
    )
  })

  it('parses named keys', () => {
    expect(parseCommandShortcut('cmd enter')).toBe(hashCommand({ key: 'Enter', meta: true }))
    expect(parseCommandShortcut('cmd return')).toBe(hashCommand({ key: 'Enter', meta: true }))
    expect(parseCommandShortcut('cmd escape')).toBe(hashCommand({ key: 'Escape', meta: true }))
    expect(parseCommandShortcut('cmd esc')).toBe(hashCommand({ key: 'Escape', meta: true }))
    expect(parseCommandShortcut('cmd backspace')).toBe(hashCommand({ key: 'Backspace', meta: true }))
    expect(parseCommandShortcut('cmd up')).toBe(hashCommand({ key: 'ArrowUp', meta: true }))
    expect(parseCommandShortcut('cmd down')).toBe(hashCommand({ key: 'ArrowDown', meta: true }))
  })

  it('parses digit keys', () => {
    expect(parseCommandShortcut('cmd 1')).toBe(hashCommand({ key: '1', meta: true }))
  })

  it('finds a command by typing the shortcut exactly as it is displayed', () => {
    // extractSubthought is bound to { key: 'e', control: true, meta: true }, i.e. Command + Control + e on Mac and
    // Ctrl + Shift + e elsewhere, since Ctrl is already the meta modifier on non-Mac platforms
    const extractKeyboard = { key: 'e', control: true, meta: true }
    expect(parseCommandShortcut(formatKeyboardShortcut(extractKeyboard))).toBe(hashCommand(extractKeyboard))

    // heading1 is bound to { key: '1', meta: true, alt: true, control: true }
    const heading1Keyboard = { key: '1', meta: true, alt: true, control: true }
    expect(parseCommandShortcut(formatKeyboardShortcut(heading1Keyboard))).toBe(hashCommand(heading1Keyboard))
  })

  describe('non-shortcut queries return null', () => {
    it('a single modifier word with no key', () => {
      expect(parseCommandShortcut('command')).toBeNull()
    })

    it('a modifier word followed by a non-key word', () => {
      expect(parseCommandShortcut('command universe')).toBeNull()
      expect(parseCommandShortcut('option universe')).toBeNull()
    })

    it('a bare key with no modifier', () => {
      expect(parseCommandShortcut('k')).toBeNull()
    })

    it('multiple keys with a modifier', () => {
      expect(parseCommandShortcut('cmd k j')).toBeNull()
    })

    it('an empty query', () => {
      expect(parseCommandShortcut('')).toBeNull()
      expect(parseCommandShortcut('   ')).toBeNull()
    })

    it('a plain multi-word label', () => {
      expect(parseCommandShortcut('new thought')).toBeNull()
    })
  })
})

describe('hashKeyDown', () => {
  /** Builds a keydown event, forcing the deprecated keyCode that jsdom otherwise derives from key. */
  const keyDownEvent = (props: KeyboardEventInit & { keyCode: number }): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', props)
    Object.defineProperty(event, 'keyCode', { get: () => props.keyCode })
    return event
  }

  // macOS composes Option + N as a dead key, remapping key and keyCode but not code. Captured from a physical
  // keypress on both browsers. https://github.com/cybersemics/em/issues/5731
  it('resolves an Option chord that macOS composed as a dead key in Chrome, which reports key Dead', () => {
    expect(hashKeyDown(keyDownEvent({ key: 'Dead', code: 'KeyN', keyCode: 192, metaKey: true, altKey: true }))).toBe(
      hashCommand({ key: 'n', meta: true, alt: true }),
    )
  })

  it('resolves an Option chord that macOS composed as a dead key in Safari, which reports key ~', () => {
    expect(hashKeyDown(keyDownEvent({ key: '~', code: 'KeyN', keyCode: 192, metaKey: true, altKey: true }))).toBe(
      hashCommand({ key: 'n', meta: true, alt: true }),
    )
  })

  it('resolves a dead-key Option chord that carries Shift rather than Command', () => {
    expect(hashKeyDown(keyDownEvent({ key: 'Dead', code: 'KeyN', keyCode: 192, altKey: true, shiftKey: true }))).toBe(
      hashCommand({ key: 'n', alt: true, shift: true }),
    )
  })

  it('prefers keyCode over code, so that a layout reporting a letter faithfully is unaffected', () => {
    // AZERTY reports keyCode 65 for the physical KeyQ, which must still hash as A rather than Q.
    expect(hashKeyDown(keyDownEvent({ key: 'a', code: 'KeyQ', keyCode: 65, altKey: true }))).toBe(
      hashCommand({ key: 'a', alt: true }),
    )
  })

  it('ignores code during IME composition, where keyCode is the 229 sentinel and no Option is held', () => {
    expect(hashKeyDown(keyDownEvent({ key: 'Process', code: 'KeyA', keyCode: 229 }))).toBe('PROCESS')
  })

  it('hashes a key that names no letter or digit', () => {
    expect(
      hashKeyDown(keyDownEvent({ key: 'ArrowDown', code: 'ArrowDown', keyCode: 40, metaKey: true, shiftKey: true })),
    ).toBe(hashCommand({ key: 'ArrowDown', meta: true, shift: true }))
  })
})

describe('handleGestureEnd', () => {
  beforeEach(initStore)

  // New Thought only chains into Outdent, so New Thought followed by Move Thought Up must not chain.
  it('do not chain a command that the first command does not allow to follow it', () => {
    store.dispatch([
      importText({
        text: `
          - a
        `,
      }),
      setCursor(['a']),
    ])

    // New Thought (rd) + Move Thought Up (udu)
    handleGestureEnd({ sequence: 'rd' + 'udu', e: {} as GestureResponderEvent })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - a`)
  })

  // https://github.com/cybersemics/em/issues/5874
  it('chain Swap Parent after Select All rather than New Thought (above), whose gesture collapses into the same swipes', () => {
    store.dispatch([
      importText({
        text: `
          - x
            - a
        `,
      }),
      setCursor(['x', 'a']),
    ])

    // Select All (ldr) + Swap Parent (ul)
    handleGestureEnd({ sequence: 'ldr' + 'ul', e: {} as GestureResponderEvent })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - a
    - x`)
  })

  // Select All (ldr) + Open Portal (ru) collapses the shared swipe into ldru, which was once an Archive alias.
  // https://github.com/cybersemics/em/issues/6350
  it('do not archive the cursor thought on Select All + Open Portal', () => {
    store.dispatch([
      importText({
        text: `
          - a
          - b
          - c
        `,
      }),
      setCursor(['b']),
    ])

    handleGestureEnd({ sequence: 'ldru', e: {} as GestureResponderEvent })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - a
  - b
  - c`)
  })

  // Select All (ldr) + Bump Thought Down (drd) is also Select All + New Grandchild (rdrd) once the shared swipe is collapsed.
  // https://github.com/cybersemics/em/issues/6350
  it('chain Bump Thought Down after Select All rather than New Grandchild, whose gesture collapses into the same swipes', () => {
    store.dispatch([
      importText({
        text: `
          - x
            - a
            - b
        `,
      }),
      setCursor(['x', 'a']),
    ])

    handleGestureEnd({ sequence: 'ldr' + 'drd', e: {} as GestureResponderEvent })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - ${''}
    - x
      - a
      - b`)
  })

  // Select All (ldr) + Uncategorize (dr) is also Select All + New Subthought (rdr) once the shared swipe is collapsed.
  // https://github.com/cybersemics/em/issues/6350
  it('chain Uncategorize after Select All rather than New Subthought, whose gesture collapses into the same swipes', () => {
    store.dispatch([
      importText({
        text: `
          - x
            - a
              - a1
            - b
              - b1
        `,
      }),
      setCursor(['x', 'a']),
    ])

    handleGestureEnd({ sequence: 'ldr' + 'dr', e: {} as GestureResponderEvent })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - x
    - a1
    - b1`)
  })

  // Select All (ldr) + Split Sentences (dlr) is also Select All + Note (rdlr) once the shared swipe is collapsed.
  // https://github.com/cybersemics/em/issues/6350
  it('chain Split Sentences after Select All rather than Note, whose gesture collapses into the same swipes', () => {
    store.dispatch([
      importText({
        text: `
          - x
            - One. Two.
            - Three. Four.
        `,
      }),
      setCursor(['x', 'One. Two.']),
    ])

    handleGestureEnd({ sequence: 'ldr' + 'dlr', e: {} as GestureResponderEvent })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - x
    - One.
    - Two.
    - Three.
    - Four.`)
  })

  // Select All (ldr) + Merge Duplicates (du) is also Select All + New Subthought (above) (rdu) once the shared swipe is collapsed.
  // Select All + Merge Duplicates stays enabled and merges the level once (https://github.com/cybersemics/em/issues/5874#issuecomment-7354086918).
  // https://github.com/cybersemics/em/issues/6350
  it('chain Merge Duplicates after Select All rather than New Subthought (above), whose gesture collapses into the same swipes', () => {
    store.dispatch([
      importText({
        text: `
          - x
            - a
              - a1
            - b
            - a
              - a2
        `,
      }),
      setCursor(['x', 'b']),
    ])

    handleGestureEnd({ sequence: 'ldr' + 'du', e: {} as GestureResponderEvent })

    const exported = exportContext(store.getState(), [HOME_TOKEN], 'text/plain')
    expect(exported).toBe(`- ${HOME_TOKEN}
  - x
    - a
      - a1
      - a2
    - b`)
  })
})

// https://github.com/cybersemics/em/issues/6516
describe('handleGestureEnd alert', () => {
  beforeEach(initStore)

  it('do not dismiss the alert of a previous command on Cursor Back', async () => {
    store.dispatch([
      importText({
        text: `
          - a
          - b
        `,
      }),
      setCursor(['b']),
    ])

    // Archive
    handleGestureEnd({ sequence: 'ldl', e: {} as GestureResponderEvent })
    await vi.runOnlyPendingTimersAsync()
    expect(store.getState().alert?.value).toBe('Archived "b"')

    // Cursor Back
    handleGestureEnd({ sequence: 'r', e: {} as GestureResponderEvent })
    await vi.runOnlyPendingTimersAsync()

    expect(store.getState().alert?.value).toBe('Archived "b"')
  })

  it('replace the gesture label when Archive deletes an empty thought', async () => {
    store.dispatch([
      importText({
        text: `
          - a
          - ${'' /* prevent trim_trailing_whitespace */}
        `,
      }),
      setCursor(['']),
    ])

    // Archive
    handleGestureEnd({ sequence: 'ldl', e: {} as GestureResponderEvent })
    await vi.runOnlyPendingTimersAsync()

    expect(store.getState().alert?.value).toBe('Deleted empty thought')
  })

  it('dismiss the gesture label of a previous command on Cursor Back', async () => {
    store.dispatch([
      importText({
        text: `
          - a
        `,
      }),
      setCursor(['a']),
    ])

    // New Thought
    handleGestureEnd({ sequence: 'rd', e: {} as GestureResponderEvent })
    await vi.runOnlyPendingTimersAsync()
    expect(store.getState().alert?.value).toBe('New Thought')

    // Cursor Back
    handleGestureEnd({ sequence: 'r', e: {} as GestureResponderEvent })
    await vi.runOnlyPendingTimersAsync()

    expect(store.getState().alert).toBe(null)
  })

  it('do not dismiss the alert of a previous command on a cancelled gesture', async () => {
    store.dispatch([
      importText({
        text: `
          - a
          - b
        `,
      }),
      setCursor(['b']),
    ])

    // Archive
    handleGestureEnd({ sequence: 'ldl', e: {} as GestureResponderEvent })
    await vi.runOnlyPendingTimersAsync()
    expect(store.getState().alert?.value).toBe('Archived "b"')

    // a gesture that matches no command
    handleGestureEnd({ sequence: 'ululul', e: {} as GestureResponderEvent })
    await vi.runOnlyPendingTimersAsync()

    expect(store.getState().alert?.value).toBe('Archived "b"')
  })

  it('dismiss the gesture label of a previous command on a cancelled gesture', async () => {
    store.dispatch([
      importText({
        text: `
          - a
        `,
      }),
      setCursor(['a']),
    ])

    // New Thought
    handleGestureEnd({ sequence: 'rd', e: {} as GestureResponderEvent })
    await vi.runOnlyPendingTimersAsync()
    expect(store.getState().alert?.value).toBe('New Thought')

    // a gesture that matches no command
    handleGestureEnd({ sequence: 'ululul', e: {} as GestureResponderEvent })
    await vi.runOnlyPendingTimersAsync()

    expect(store.getState().alert).toBe(null)
  })
})

// Each pair below depends on its order: the first test leaves module state behind in commands.ts, and the second checks
// that it did not reach it. The store is initialized and the fake clock installed once per describe, so no test
// reinstalls the clock and discards what the last one left; the only thing between the two tests is the reset that
// setupTests runs after every test.
// https://github.com/cybersemics/em/issues/5247
describe('isolation between tests', () => {
  afterAll(() => {
    vi.useRealTimers()
  })

  describe('gesture menu timer', () => {
    beforeAll(async () => {
      await initStore()
      // settle what initStore scheduled, so that the only timer counted is the gesture menu
      await vi.runAllTimersAsync()
    })

    it('schedule the gesture menu and end without advancing the clock', () => {
      handleGestureSegment({ gesture: 'r', sequence: 'r' })
      expect(vi.getTimerCount()).toBe(1)
    })

    it('start the next test with no gesture menu pending', () => {
      expect(vi.getTimerCount()).toBe(0)
    })
  })

  describe('key command', () => {
    beforeAll(() => initStore())

    it('press Enter without releasing it', () => {
      keyDown(new KeyboardEvent('keydown', { key: 'Enter' }))
    })

    it('do not treat input in the next test as the held Enter', () => {
      const e = new InputEvent('beforeinput', { inputType: 'insertText', data: 'a', cancelable: true })
      beforeInput(e)
      expect(e.defaultPrevented).toBe(false)
    })
  })
})

describe('stubbed commands', () => {
  /** Loads fresh copies of commands.ts and the store with testFlags.stubCommands set to the given stubs, by default one command bound to Cmd+K, since the global commands are read once when commands.ts loads. Returns the fresh commands module. */
  const loadStubbed = async (
    stubs: NonNullable<typeof testFlags.stubCommands> = [{ label: 'Stub', keyboard: { key: 'k', meta: true } }],
  ) => {
    // initStore in an earlier test leaves fake timers on, which stall the fresh initStore below
    vi.useRealTimers()
    vi.resetModules()
    const { default: freshTestFlags } = await import('../e2e/testFlags')
    freshTestFlags.stubCommands = stubs
    const commands = await import('../commands')
    const { default: initStore } = await import('../test-helpers/initStore')
    await initStore()
    return commands
  }

  afterEach(() => {
    vi.resetModules()
  })

  it('list only the stubbed commands', async () => {
    const commands = await loadStubbed()
    expect(commands.globalCommands.map(command => command.label)).toEqual(['Stub'])
  })

  it('keep a registered command given by id', async () => {
    const commands = await loadStubbed(['cancel', { label: 'Stub' }])
    expect(commands.globalCommands.map(command => command.id)).toEqual(['cancel', 'Stub'])
    expect(commands.globalCommands[0]).toBe(commands.commandById('cancel'))
  })

  it('run a stubbed command from its keyboard shortcut', async () => {
    const commands = await loadStubbed()
    const exec = vi.spyOn(commands.globalCommands[0], 'exec')
    commands.keyDown(new KeyboardEvent('keydown', { key: 'k', metaKey: true }))
    expect(exec).toHaveBeenCalledTimes(1)
  })

  it('do not run a registered command while the commands are stubbed', async () => {
    const commands = await loadStubbed()
    const exec = vi.spyOn(commands.commandById('settings'), 'exec')
    // Settings (Cmd+,)
    commands.keyDown(new KeyboardEvent('keydown', { key: ',', metaKey: true }))
    expect(exec).not.toHaveBeenCalled()
  })

  it('find registered commands by id', async () => {
    const commands = await loadStubbed()
    expect(commands.commandById('newThought')?.id).toBe('newThought')
  })
})
