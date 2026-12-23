import { hashCommand, hashKeyDown } from '../commands'

// isMac is read when commands.ts hashes a shortcut, so it is mocked for the whole file. The other platforms are covered
// in commands.ts, where jsdom reports no platform and isMac is false.
vi.mock('../browser', async importOriginal => {
  const actual = await importOriginal<typeof import('../browser')>()
  return { ...actual, isMac: true }
})

describe('hashKeyDown on Mac', () => {
  it('matches a Command + Control shortcut when both are held', () => {
    expect(hashKeyDown(new KeyboardEvent('keydown', { key: 'e', metaKey: true, ctrlKey: true }))).toBe(
      hashCommand({ key: 'e', meta: true, control: true }),
    )
  })

  it('does not match a Command + Control shortcut when only Control is held', () => {
    expect(hashKeyDown(new KeyboardEvent('keydown', { key: 'e', ctrlKey: true }))).not.toBe(
      hashCommand({ key: 'e', meta: true, control: true }),
    )
  })

  it('does not treat Control as Command', () => {
    expect(hashKeyDown(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }))).not.toBe(
      hashCommand({ key: 'z', meta: true }),
    )
  })
})
