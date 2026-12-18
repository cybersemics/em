import { CapacitorConfig } from '@capacitor/cli'
import * as dotenv from 'dotenv'
import * as path from 'path'

const nodeEnv = process.env.NODE_ENV || 'development'
const buildMode = process.env.BUILD_MODE || 'server'
console.info(`Configuring ${nodeEnv} build in ${buildMode} mode`)

// Explicit build overrides must win over the environment-specific dotenv files.
const mainUrlFromEnv = process.env.CAPACITOR_MAIN_URL
const serverUrlFromEnv = process.env.CAPACITOR_SERVER_URL

dotenv.config({ path: path.resolve(process.cwd(), '.env') })
dotenv.config({ path: path.resolve(process.cwd(), `.env.${nodeEnv}`), override: true })
dotenv.config({ path: path.resolve(process.cwd(), `.env.${nodeEnv}.local`), override: true })

// Both native shells use this origin for main and for their URL allow-list.
const mainUrl = new URL(mainUrlFromEnv ?? process.env.CAPACITOR_MAIN_URL ?? '')
if (mainUrl.protocol !== 'https:' || mainUrl.href !== mainUrl.origin + '/') {
  throw new Error('CAPACITOR_MAIN_URL must be an HTTPS origin without credentials, path, query or fragment.')
}

const serverConfig =
  nodeEnv === 'development' && buildMode === 'server'
    ? {
        server: {
          url: serverUrlFromEnv ?? process.env.CAPACITOR_SERVER_URL,
        },
        webDir: 'public',
      }
    : {
        webDir: 'build',
      }

const config: CapacitorConfig = {
  appId: 'com.thinkwithem.em',
  appName: 'em',
  ...serverConfig,
  ios: {
    backgroundColor: '000000',
  },
  plugins: {
    TestShell: {
      mainUrl: mainUrl.origin,
    },
    Keyboard: {
      resize: 'none',
    },
  },
}

export default config
