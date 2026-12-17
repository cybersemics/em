import { spawnSync } from 'child_process'
import fs from 'fs'
import path from 'path'
import baseConfig from './wdio.base.conf.js'

const HOST = process.env.APPIUM_HOST || '127.0.0.1'
const PORT = process.env.APPIUM_PORT ? parseInt(process.env.APPIUM_PORT, 10) : 4723

/**
 * WDIO configuration for local Appium testing.
 * Use this ONLY if you want to test with a local iOS Simulator.
 *
 * Alternative: Use BrowserStack instead (yarn test:ios:browserstack) - no local setup needed.
 * BrowserStack can test your localhost app via secure tunnel - see wdio.browserstack.conf.ts.
 *
 * Prerequisites:
 * 1. Install Appium: npm install -g appium.
 * 2. Install XCUITest driver: appium driver install xcuitest.
 * 3. Start Appium: appium.
 * 4. Start the app: yarn start (on port 3000).
 *
 * Run: yarn test:ios:local.
 */
export const config: WebdriverIO.Config = {
  ...baseConfig,

  // Fail the run outright when the app is not being served, rather than letting the origin check
  // throw: WebdriverIO logs a failed launcher hook and then boots the simulator anyway, so every
  // spec would time out against a page that isn't the app.
  onPrepare: async function () {
    try {
      await baseConfig.onPrepare()
    } catch (err) {
      console.error(`\niOS test setup failed: ${err instanceof Error ? err.message : String(err)}\n`)
      process.exit(1)
    }
  },

  // Install the dev server's self-signed cert into the iOS Simulator's trust store
  // so Safari treats HTTPS as fully trusted (no localStorage/sessionStorage restrictions).
  // Runs after Appium boots the simulator, before navigating to the app.
  before: async function () {
    const certPath = path.resolve(process.cwd(), 'node_modules/.vite/basic-ssl/_cert.pem')

    if (!fs.existsSync(certPath)) {
      throw new Error(
        `Self-signed cert not found at node_modules/.vite/basic-ssl/_cert.pem. Run 'yarn start' at least once to generate it, then re-run the tests.`,
      )
    }

    const result = spawnSync('xcrun', ['simctl', 'keychain', 'booted', 'add-root-cert', certPath], { stdio: 'pipe' })
    if (result.status !== 0) {
      const stderr = result.stderr?.toString().trim()
      throw new Error(`Failed to install cert in iOS Simulator: ${stderr || 'unknown error'}`)
    }

    // Call base before hook (navigates to the app)
    await baseConfig.before()
  },

  // Runner Configuration
  hostname: HOST,
  port: PORT,
  path: '/',

  // Capabilities
  capabilities: [
    {
      ...baseConfig.baseCapabilities,
      'appium:deviceName': process.env.IOS_DEVICE_NAME || 'iPhone 15 Plus',
      'appium:platformVersion': process.env.IOS_PLATFORM_VERSION || '18.3',
      'appium:newCommandTimeout': 240,
      // The desktop Safari specs run only on BrowserStack's Mac.
      'wdio:exclude': [path.resolve(process.cwd(), 'src/e2e/iOS/__tests__/**/*.macos.ts')],
    },
  ],
}

export default config
