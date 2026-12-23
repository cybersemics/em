import Command from '../@types/Command'
import { thoughtspaceRuntime } from '../data-providers/thoughtspace'
import sleep from '../util/sleep'

/** The longest that a reload waits for thoughts to be saved, in milliseconds, so that a stuck write cannot block it. */
const SAVE_TIMEOUT = 1000

/** Reloads the app, as Command/Ctrl + R reloads a browser tab, which the desktop app otherwise has no way to do short of quitting it. It first waits for thoughts to be saved, including an edit that was pending when the command was executed. */
const reloadCommand = {
  id: 'reload',
  label: 'Reload' as const,
  systemMenu: 'View',
  description: 'Reload the app.',
  keyboard: { key: 'r', meta: true },
  multicursor: false,
  // A browser reloads with a dialog open, too.
  allowExecuteFromModal: true,
  // Reloading belongs to the app shell rather than to em's commands, so neither Help nor the Command Universe lists it.
  hideFromHelp: true,
  exec: () => {
    Promise.race([thoughtspaceRuntime.waitForIdle(), sleep(SAVE_TIMEOUT)])
      // reload even if thoughts could not be saved
      .catch(err => console.error('Thoughts could not be saved before reloading', err))
      .then(() => window.location.reload())
  },
} satisfies Command

export default reloadCommand
