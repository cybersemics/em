# Native app development with Capacitor

Start with the [installation instructions](../README.md#native-app-development). Both platform commands sync the selected native project and open its IDE. Press **Run** to build and install em. The first launch opens **main**. Touch and hold **em** on the Home Screen and choose **Change Build** to switch to a PR or a nearby server. The app remembers your selection.

## Run from the IDE

- **iOS** — `yarn cap:ios` opens `ios/App/App.xcworkspace` in Xcode. For a physical iPhone, choose your team under **App → Signing & Capabilities**. Keep local signing changes out of commits.
- **Android** — `yarn cap:android` opens `android/` in Android Studio. Use Gradle JDK 21 and let the project sync. For a USB-connected phone, enable USB debugging and accept the connection on the device.

After changing native dependencies or Capacitor settings, rerun the platform command. To sync without opening the IDE, run `yarn cap:sync ios` or `yarn cap:sync android`. A sync copies the assets and configuration, refreshes the native plugins and installs CocoaPods dependencies on iOS. Use `yarn cap:copy ios` or `yarn cap:copy android` if only the assets or configuration changed.

## Testing a production build

Run `yarn cap:ios:static` or `yarn cap:android:static` and press **Run**. This builds em's production web bundle and embeds it in a debuggable native app. The app opens the bundled code without a server or build switcher. For a store release, native release signing and distribution are separate steps.

Run `yarn cap:ios` or `yarn cap:android` again to return to development. The commands leave the other platform's settings alone.

## Troubleshooting

- **Wrong build opens** — Use the **App** scheme in Xcode or the **debug** variant for `:app` under **Build → Select Build Variant** in Android Studio. These defaults follow the last sync. The explicit **Test Shell** scheme and **shell** variant always include the switcher. If the IDE prompts you to reload the project or sync Gradle, accept.
- **Missing native files or plugins** — Check that `yarn exec node -v` reports Node 24 or later, then rerun the platform command. If Android Studio is installed in a custom location, open `android/` manually or set `CAPACITOR_ANDROID_STUDIO_PATH`.
- **No nearby servers** — Run `yarn start` on the same local network, allow local network access and check that the network permits device discovery. Use **Enter URL** with the network address Vite prints if discovery fails. For the Android emulator, use `https://10.0.2.2:3000` with Vite's actual port.
- **PR won't open** — Check that the PR's latest commit has a successful Vercel preview. Web previews can only test the native code and plugins already installed on the device.

## Build modes

Capacitor records the development mode in `plugins.TestShell.enabled` when copying the app configuration. Xcode's **App** scheme reads the [generated Debug settings](../scripts/capacitor-build-settings.mjs) and [Gradle](../android/app/build.gradle) reads the generated JSON. Both choose the native code and resources at build time. The IDE's personal settings are unchanged.

For tooling that needs a fixed server, set `BUILD_MODE=server` and `CAPACITOR_SERVER_URL` when syncing. This uses the standard bridge without the switcher. The [BrowserStack build](../scripts/build-em-browserstack-ipa.sh) uses this mode. An explicit server URL in the process environment also selects it if `BUILD_MODE` is unset. Development builds discover local servers automatically.

`yarn cap:sync:prod` builds and syncs the production web bundle. `yarn cap:copy:prod` copies an existing bundle. Pass `ios` or `android` to limit either command to one platform.

## Main server

`CAPACITOR_MAIN_URL` in the root `.env` sets the published main server for iOS and Android. Use an HTTPS origin such as `https://main.example.org`. Override it in `.env.development.local` or set it in the environment when running `yarn exec cap copy ios` or `yarn exec cap copy android`. Explicit environment values take precedence. Rebuild after copying. Both build scripts run the copy step automatically. Both platforms read `plugins.TestShell.mainUrl` from the generated Capacitor configuration. The development server setting `CAPACITOR_SERVER_URL` is independent.

## iOS

The **App** scheme runs Debug with the selected mode and archives Release without the switcher. The **Test Shell** scheme uses `Debug-Shell` for Run and `Release-Shell` for Archive. Builds with the switcher define `TEST_SHELL`, require iOS 17 and copy a [minimal connection page](../ios/App/TestShell/index.html) into the bundle's `public/` directory. Capacitor requires that page even when loading remotely. Swift chooses the server or a downloaded build at launch.

Both schemes use `com.thinkwithem.em.dev` for Debug builds and `com.thinkwithem.em` for Release builds. Running either scheme from Xcode replaces the other development build and leaves the TestFlight installation and its local data separate. Both installations use the same **em** name and icon.

[`scripts/build-test-shell.sh`](../scripts/build-test-shell.sh) builds the **Test Shell** scheme for the arm64 iOS Simulator without signing, uploading or deploying. The output is `.local/test-shell/DerivedData/Build/Products/Debug-Shell-iphonesimulator/App.app`. Set `SHELL_CONFIGURATION=Release` to build into `Release-Shell-iphonesimulator` instead.

The shell initially loads published main at `https://main.emthought.space`. The app shows no build controls of its own: touching and holding its home-screen icon offers a **Change Build** quick action, which opens a native switcher independently of the web content and closes the keyboard if a thought was being edited. The switcher always lists main first, then nearby dev servers when any are found, recently opened builds, and the open pull requests GitHub most recently updated. The current build is checked wherever it appears. **Scan QR**, **Enter PR**, and **Enter URL** open any other build. There are no bundled em builds, sandbox choices, or user-supplied storage keys.

Choosing a build opens a loading page in the switcher that lists each step — finding a pull request's preview or checking the address, reading the build manifest, downloading and verifying files, and opening the build — with a progress bar and each verified file as it arrives. A failed step shows its error, with **Try Again**.

A pull request opens its newest successful preview deployment, which GitHub records against the head commit, including for pull requests from forks. A pull request with no finished preview, such as one awaiting approval to run or one that changes only files the preview ignores, cannot be opened. The switcher reads GitHub without credentials, which GitHub limits to 60 requests an hour per network: the pull request list costs one request, refreshed at most once a minute and kept on the device so it stays visible when a refresh fails, and opening a pull request costs about two more. A failure shows GitHub's own error message, with **Retry** for the list. Each build shows the short SHA of its commit where one is known: a downloaded copy's own commit, a pull request's head, or main's head, which the shell reads over git's own protocol, as `git ls-remote` does, so it does not count toward the API limit. em's build names its commit in a `<meta name="em-commit">` tag, which the shell reads once the selected build renders. When the running or downloaded main is behind main's head, its row shows **Update Available** with both SHAs, and choosing it loads the newer commit. The main row shows the Git head, which can be ahead of the latest successful deployment.

### Launch and storage

On a cold launch, the shell checks the selected build before creating the Capacitor bridge. Main reads the published manifest directly, including on first launch. For a PR, the shell asks GitHub for its head and looks up the successful preview only when the commit changes or its download is missing. It checks the manifest commit against that head. A matching local revision opens without downloading the files again. Dev servers and standalone URLs open directly. Resuming an open app does not replace its page.

With a cached build, the launch spinner stays hidden during the update check and appears only if a download starts. Without a usable local copy, the spinner appears as soon as the check starts.

The shell waits up to 30 seconds for the new build. A failed check, pending deployment, timeout or failed verification keeps the existing selection. A download is staged in a new folder and selected only after all files pass verification. If em never renders, the next launch restores the previous selection and skips the update check. This checks rendering, not database health. The **Change Build** shortcut bypasses the wait.

Each downloaded PR uses a persistent WebKit store keyed by PR number. The files load at Capacitor's local origin, so a change in Vercel URL preserves localStorage, IndexedDB and OPFS. Main and standalone URLs use the normalized scheme, host and port. Old live previews keep their original URL storage. A live page and a downloaded copy have different web origins, so existing live data does not transfer to downloads. Switching recreates the whole bridge. Use disposable test data. Old folders and stores are not automatically deleted.

Allowed addresses are main, em preview hosts matching `em-*-cybersemics.vercel.app`, and literal private IPv4, loopback, or `.local` hosts. Main and previews require HTTPS; dev servers can use HTTP or HTTPS. Relaxed certificate trust is limited to local hosts. The scanner accepts the existing preview QR code's root URL; its camera requires a physical device. The preview hostname pattern must match the project's actual Vercel team alias before testing a preview with a different alias.

`yarn start` advertises the dev server on the local network over Bonjour (mDNS), through the `em-advertise-dev-server` plugin in [`vite.config.ts`](../vite.config.ts), on macOS, Linux and Windows alike. It advertises a `_em-dev._tcp` service named `em (<branch>) on <computer>:<port>`, pointing at a host name of its own, `<computer>-em-<port>.local`, which resolves to the computer's addresses. Answering for the computer's own `.local` name would contest it with the operating system's responder, and macOS renames a computer whose name is contested, so the plugin never does. The computer and port in both names keep servers on the same branch, on one computer or several, apart. A server bound only to localhost is not advertised, nor is one run under Vitest, Puppeteer or CI, and the advertisement is withdrawn when the server stops. The switcher lists each server by the branch in its name. The app's `Info.plist` declares the `_em-dev._tcp` Bonjour service and the local-network and camera permission descriptions, which iOS shows only when the shell first looks for dev servers or opens the scanner. Dev servers always load live and are never mirrored.

### Deployment manifest

The **Generate em build manifest** step in [Vercel Preview](../.github/workflows/vercel-preview.yml) and [Vercel Production](../.github/workflows/vercel-production.yml) runs [the generator](../scripts/test-shell-manifest.mjs) on `.vercel/output/static` between `vercel build` and `vercel deploy --prebuilt`, only for em. It records the checked-out commit, the preview PR number when present, and every other file's path, size and SHA-256. Preview takes the generator from the workflow revision so even a PR branch that predates it can publish the manifest. A local run without arguments uses `build/`. The app's [Vercel configuration](../vercel.json) sets `Cache-Control: no-cache` for the manifest.

A QR code or typed preview URL joins a PR's thoughtspace only when GitHub confirms the manifest's PR number, current head and deployment address. Otherwise the URL opens separately. Deployments without a manifest load live and require a connection. The switcher marks downloaded copies **Cached**.

## Android

[`scripts/build-test-shell-android.sh`](../scripts/build-test-shell-android.sh) builds the explicit `shell` variant and produces a debug-signed APK at `android/app/build/outputs/apk/shell/app-shell.apk`. The `shell` variant inherits the `.dev` suffix from `debug`, so both use `com.emtheapp.em.dev` and replace each other. The `release` variant uses `com.emtheapp.em` and can stay installed alongside either development build. Both installations use the same **em** name and icon.

Development builds compile [`android/app/src/shell`](../android/app/src/shell), use Android 9 (API 28) or newer and include the QR scanner. The same sources are always available through the explicit `shell` build type. Release builds omit them. The launcher checks for updates before opening `ShellActivity`, a subclass of `MainActivity`. It sets `server.url` to the selected build or removes it to serve a downloaded build from disk.

The switcher, loading page, allow-list, GitHub requests, update check, manifest verification, launch rollback and texts follow the iOS shell, drawn with native Android views on a pure black background. **Change Build** is a launcher shortcut, shown when the icon is touched and held, and the shell adds it the first time it opens. Choosing it opens the switcher over the running build without reloading it. Nearby dev servers are found with Android's network service discovery, `NsdManager`, and listed by their IPv4 address rather than their `.local` name. **Scan QR** opens Google's code scanner from Play services (`play-services-code-scanner`, a dependency of the `shell` build type only), restricted to QR codes, and loads the address it reads through the same path as **Enter URL**, so the allow-list applies. Play services draws the camera view itself, so the shell asks for no camera permission. The shell's manifest asks Play services to download the scanner's module when the shell is installed; until that download finishes, Scan QR says the scanner is still downloading. Cancelling returns to the switcher, and any other failure is shown in a dialog.

Each downloaded PR or standalone server has its own WebView data directory, named `app_webview_shell-<id>` after the same SHA-256 identity as the iOS store. Chromium keeps cookies, localStorage, IndexedDB, OPFS, Cache Storage, service workers and the HTTP cache there, so different PRs are isolated. On WebViews with document-start scripts the shell disables service worker registration for downloaded builds so a worker cannot serve the previous commit. Android fixes a process's data directory before its first WebView is created and cannot change it afterwards, so choosing a build saves the selection and restarts the app process, which takes about a second. Rollback counts launches from that restart: if em has not rendered by the next launch after it, the shell returns to the previous build. AndroidX WebKit's multi-profile API would switch storage without a restart, but Capacitor reaches the default profile directly, through `CookieManager.getInstance()` and `ServiceWorkerController.getInstance()`, so cookies and service workers would not follow the selected build.

The shell accepts self-signed certificates only from local hosts, in its own `WebViewClient`, and allows plain HTTP, which the allow-list permits only for local hosts. An emulator reaches a dev server on the host computer at `10.0.2.2`, which **Enter URL** accepts.
