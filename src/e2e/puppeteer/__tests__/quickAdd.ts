import exportThoughts from '../helpers/exportThoughts'
import newThought from '../helpers/newThought'
import pressDeadKey from '../helpers/pressDeadKey'
import waitForSelector from '../helpers/waitForSelector'

vi.setConfig({ testTimeout: 20000, hookTimeout: 20000 })

// https://github.com/cybersemics/em/issues/5193
it('Option + N opens Quick Add without leaving its dead key accent in the thought being edited', async () => {
  await newThought('a')

  // On macOS, Option + N composes ˜ into the thought before the keydown
  await pressDeadKey('n', '˜')
  await waitForSelector('[aria-label=empty-thoughtspace]')

  const exported = await exportThoughts()
  expect(exported).toBe(`
- a
`)
})
