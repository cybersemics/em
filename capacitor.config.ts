import { CapacitorConfig } from '@capacitor/cli'
import * as dotenv from 'dotenv'
import * as path from 'path'

// Explicit build overrides must win over the environment-specific dotenv files.
const mainUrlFromEnv = process.env.CAPACITOR_MAIN_URL
const serverUrlFromEnv = process.env.CAPACITOR_SERVER_URL
const nodeEnv = process.env.NODE_ENV || 'development'
// Tools targeting a specific server (including BrowserStack) need the regular app without the build switcher.
const buildMode =
  nodeEnv === 'development' ? process.env.BUILD_MODE || (serverUrlFromEnv ? 'server' : 'development') : 'static'
const developmentBuild = buildMode === 'development'
console.info(`Configuring ${nodeEnv} build in ${buildMode} mode`)

dotenv.config({ path: path.resolve(process.cwd(), '.env') })
dotenv.config({ path: path.resolve(process.cwd(), `.env.${nodeEnv}`), override: true })
dotenv.config({ path: path.resolve(process.cwd(), `.env.${nodeEnv}.local`), override: true })

// Both native shells use this origin for main and for their URL allow-list.
const mainUrl = new URL(mainUrlFromEnv ?? process.env.CAPACITOR_MAIN_URL ?? '')
if (mainUrl.protocol !== 'https:' || mainUrl.href !== mainUrl.origin + '/') {
  throw new Error('CAPACITOR_MAIN_URL must be an HTTPS origin without credentials, path, query or fragment.')
}

const serverConfig =
  developmentBuild || buildMode === 'server'
    ? {
        server: {
          url: developmentBuild ? mainUrl.origin : (serverUrlFromEnv ?? process.env.CAPACITOR_SERVER_URL),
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
      enabled: developmentBuild,
      mainUrl: mainUrl.origin,
    },
    Keyboard: {
      resize: 'none',
    },
  },
}

export default config
