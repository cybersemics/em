/** Test coverage of basic UI appearance. Snapashots only. Do not place behavioral tests here. If a component has snapshot and behavioral tests, move them to a separate test file. */
import path from 'path'
import { KnownDevices } from 'puppeteer'
import openCommandCenterCommand from '../../../commands/openCommandCenter'
import configureSnapshots from '../configureSnapshots'
import clickThought from '../helpers/clickThought'
import command from '../helpers/command'
import deviceEmulation from '../helpers/deviceEmulation'
import gesture from '../helpers/gesture'
import hide from '../helpers/hide'
import hideHUD from '../helpers/hideHUD'
import paste from '../helpers/paste'
import { PreloadedTestFlags } from '../helpers/preloadTestFlags'
import press from '../helpers/press'
import screenshot from '../helpers/screenshot'
import setFontSize from '../helpers/setFontSize'
import setTheme from '../helpers/setTheme'
import useTestFlags from '../helpers/useTestFlags'
import waitForBackgroundImage from '../helpers/waitForBackgroundImage'
import waitForBrowserSettled from '../helpers/waitForBrowserSettled'
import waitForSelector from '../helpers/waitForSelector'
import { page } from '../session'

expect.extend({
  toMatchImageSnapshot: configureSnapshots({ fileName: path.basename(__filename).replace('.ts', '') }),
})

/** A fixed list of commands, enough to fill every column of the Gesture Menu at a wide viewport. Cancel and Command Universe are kept, since the Gesture Menu always lists them after the matching commands. */
const STUB_COMMANDS: NonNullable<PreloadedTestFlags['stubCommands']> = [
  'cancel',
  'openMobileCommandUniverse',
  ...(['r', 'rd', 'ru', 'rl', 'rdr', 'rdl', 'rur', 'rul', 'rdu', 'rud', 'rld', 'rlu', 'rdrd'] as const).map(
    (gesture, i) => ({
      label: `Command ${i + 1}`,
      gesture,
      description: `Description of command ${i + 1}.`,
    }),
  ),
]

/** A fixed list of commands with keyboard shortcuts, enough to overflow the Command Universe list. Every command but one has an icon, so that the snapshot covers the position of an icon and of the placeholder that keeps the row layout without one. One description is long enough to wrap onto a second line. Open Command Universe is kept, since the command that opens the dialog has to exist for the test to open it; it hides itself from the list. */
const COMMAND_UNIVERSE_STUB_COMMANDS: NonNullable<PreloadedTestFlags['stubCommands']> = [
  'openMobileCommandUniverse',
  ...Array.from({ length: 8 }, (_, i) => ({
    label: `Command ${i + 1}`,
    keyboard: { key: (i + 1).toString(), meta: true },
    description:
      i === 3
        ? `Description of command ${i + 1}, long enough to wrap onto a second line so that the snapshot covers multiline descriptions.`
        : `Description of command ${i + 1}.`,
    icon: i !== 2,
  })),
]

vi.setConfig({ testTimeout: 20000, hookTimeout: 20000 })

describe('CommandUniverse', () => {
  // stub the commands so that the snapshot covers only the appearance of the command list and does not change whenever a command is added, removed, or renamed
  useTestFlags({ stubCommands: COMMAND_UNIVERSE_STUB_COMMANDS })

  it('standard view', async () => {
    // hide the HUD so that the snapshot only includes the Command Universe and is not affected by unrelated toolbar or navbar changes
    await hideHUD()

    await press('P', { meta: true })

    // wait for the Command Universe to appear before taking the screenshot
    await waitForSelector('input[aria-label="Search for a command"]')

    expect(await screenshot()).toMatchImageSnapshot({
      customSnapshotIdentifier: 'commandUniverse',
    })
    await setTheme('Light')
    expect(await screenshot()).toMatchImageSnapshot({
      customSnapshotIdentifier: 'commandUniverse-light',
    })
  })
})

describe('MobileCommandUniverse', () => {
  deviceEmulation.useForSuite(KnownDevices['iPhone 15 Pro'])

  // The dialog follows the user's font size. See docs/liminal-ui/a11y.md.
  it.each([13, 16, 30])('standard view at font size %i', async fontSize => {
    await hideHUD()
    await setFontSize(fontSize)

    await command('openMobileCommandUniverse')
    await waitForSelector('::-p-aria([name="Commands"][role="heading"])')

    expect(await screenshot()).toMatchImageSnapshot()
  })
})

describe('GestureMenu', () => {
  describe('smaller viewport (< 400px)', () => {
    deviceEmulation.useForSuite(KnownDevices['iPhone 15 Pro'])

    it('render 1 column at max', async () => {
      await hideHUD()

      await paste('Hello')

      // When cursor is on the thought, gesture menu is rendered with two new options. When cursor is null, those options are not shown. Hence always be consistent and set cursor to the thought.
      await clickThought('Hello')

      // swipe and hold an invalid gesture so that the snapshot just includes Cancel and Command Universe and does not need to be updated every time a gesture is added or changed.
      await gesture('rdldrd', { hold: true })

      // wait for the gesture menu to appear
      await waitForSelector('[data-testid=popup-value]')

      // wait for the glow background image to be decoded and painted before taking the snapshot. The element is in the
      // DOM before its image is available to the renderer, so a screenshot taken as soon as it appears can be missing
      // the glow entirely.
      await waitForBackgroundImage('[data-testid=glow-background]')

      // Hide the gesture trace before taking the snapshot. Its glow is drawn on a canvas and can render slightly
      // differently across environments, causing flaky snapshot diffs. The trace is not relevant to this snapshot,
      // so we hide it to keep the result consistent.
      await hide('[data-testid=gesture-trace]')

      expect(await screenshot()).toMatchImageSnapshot()
    })

    // The gesture menu follows the user's font size. See docs/liminal-ui/a11y.md.
    it.each([13, 30])('render 1 column at max at font size %i', async fontSize => {
      await hideHUD()

      await paste('Hello')
      await clickThought('Hello')

      await setFontSize(fontSize)

      await gesture('rdldrd', { hold: true })
      await waitForSelector('[data-testid=popup-value]')
      await waitForBackgroundImage('[data-testid=glow-background]')
      await hide('[data-testid=gesture-trace]')

      expect(await screenshot()).toMatchImageSnapshot()
    })
  })

  describe('wider viewport (>= 400px)', () => {
    // Use iPad Mini landscape to test a viewport wide enough for multiple columns
    deviceEmulation.useForSuite(KnownDevices['iPad Mini landscape'])

    // replace the registered commands with a fixed list so that the snapshot does not need to be updated every time a command is added, removed, or renamed
    useTestFlags({ stubCommands: STUB_COMMANDS })

    it('render possible commands in multiple columns', async () => {
      await hideHUD()

      await paste('Hello')

      // When cursor is on the thought, gesture menu is rendered with two new options. When cursor is null, those options are not shown. Hence always be consistent and set cursor to the thought.
      await clickThought('Hello')

      // swipe and hold r gesture so that the snapshot shows the gesture menu commands in multiple columns
      await gesture('r', { hold: true })

      // wait for the gesture menu to appear
      await waitForSelector('[data-testid=popup-value]')

      // wait for the glow background image to be decoded and painted before taking the snapshot. The element is in the
      // DOM before its image is available to the renderer, so a screenshot taken as soon as it appears can be missing
      // the glow entirely.
      await waitForBackgroundImage('[data-testid=glow-background]')

      // Hide the gesture trace before taking the snapshot. Its glow is drawn on a canvas and can render slightly
      // differently across environments, causing flaky snapshot diffs. The trace is not relevant to this snapshot,
      // so we hide it to keep the result consistent.
      await hide('[data-testid=gesture-trace]')

      expect(await screenshot()).toMatchImageSnapshot()
    })
  })
})

describe('Tip', () => {
  deviceEmulation.useForSuite(KnownDevices['iPhone 15 Pro'])

  // Tips follow the user's font size. See docs/liminal-ui/a11y.md.
  it.each([13, 16, 30])('new thought tip at font size %i', async fontSize => {
    await hideHUD()

    // a thought, so that the empty thoughtspace's own instructions are not in the snapshot
    await paste('Hello')
    await clickThought('Hello')

    await setFontSize(fontSize)

    // Close the keyboard so Tip isn't hidden on touch devices, then show TipId.NewThought.
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur()
      }
      window.em.store.dispatch({ type: 'setCursor', path: null, isKeyboardOpen: false })
      window.em.store.dispatch({ type: 'showTip', tip: 0 })
    })
    await waitForSelector('::-p-text(Clear)')
    await waitForBackgroundImage('.notification__glow')
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-notification-opacity-wrapper]')
      return !!el && parseFloat(getComputedStyle(el).opacity) === 1
    })
    await waitForBrowserSettled()

    expect(await screenshot()).toMatchImageSnapshot()
  })
})

describe('CommandCenter', async () => {
  deviceEmulation.useForSuite(KnownDevices['iPhone 15 Pro'])

  it('standard view', async () => {
    // the undo button toggles between active and inactive states for some reason. Hence hide the HUD to ensure the undo button is not visible.
    await hideHUD()

    await paste('Hello')

    // Sometimes after pasting, the cursor is not on the thought. Hence click it to ensure the cursor is on the thought.
    await clickThought('Hello')

    // open the Command Center
    await gesture(openCommandCenterCommand)

    // wait for the command center panel to appear before taking screenshot
    await waitForSelector('[data-testid=command-center-panel]')

    expect(await screenshot()).toMatchImageSnapshot()
  })
  // The Command Center follows the user's font size. See docs/liminal-ui/a11y.md.
  it.each([13, 30])('standard view at font size %i', async fontSize => {
    await hideHUD()

    await paste('Hello')
    await clickThought('Hello')

    await setFontSize(fontSize)

    await gesture(openCommandCenterCommand)
    await waitForSelector('[data-testid=command-center-panel]')

    expect(await screenshot()).toMatchImageSnapshot()
  })
})
