import { DEFAULT_FONT_SIZE } from '../../../constants'
import command from './command'
import hide from './hide'

/** Sets the user's font size by running the Increase or Decrease Font Size command once per step from the default, as the user does. Hides the alert that the commands show, so it does not appear in snapshots. Assumes the font size is at its default, as it is at the start of each test. */
const setFontSize = async (fontSize: number) => {
  const steps = fontSize - DEFAULT_FONT_SIZE
  for (let i = 0; i < Math.abs(steps); i++) {
    await command(steps > 0 ? 'fontSizeUp' : 'fontSizeDown')
  }
  await hide('[data-testid=alert]')
}

export default setFontSize
