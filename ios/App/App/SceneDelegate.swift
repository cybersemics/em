import UIKit
import Capacitor

/// Scene delegate for the app's single window scene.
///
/// UIKit requires apps built against the iOS 27 SDK to adopt the UIScene lifecycle, and traps at
/// launch if they do not. In normal builds the scene configuration in `Info.plist` names `Main.storyboard`, so UIKit
/// creates the window and installs `DevServerViewController` as its root before `willConnectTo` is
/// called. This delegate must not replace that window: Capacitor's template creates a plain
/// `CAPBridgeViewController` here, which would drop the custom web view and the dev server
/// certificate plugin. The test shell disables the storyboard and installs the same custom controller
/// once it has chosen the build.
///
/// The URL and user activity callbacks are forwarded to `SceneDelegateProxy` so the App plugin
/// still receives deep links and Universal Links, which arrive here rather than at the
/// `AppDelegate` once a scene is in use.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    #if TEST_SHELL
    private var update: Task<Void, Never>?
    private var timeout: Task<Void, Never>?
    #endif

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
        #if TEST_SHELL
        UIApplication.shared.shortcutItems = [UIApplicationShortcutItem(type: "shell.changeBuild", localizedTitle: "Change Build", localizedSubtitle: nil, icon: UIApplicationShortcutIcon(systemImageName: "arrow.triangle.2.circlepath"), userInfo: nil)]
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        self.window = window
        let shell = TestShell.shared
        if connectionOptions.shortcutItem?.type == "shell.changeBuild" || shell.rolledBack ||
            (shell.selected.pr == nil && shell.selected.address != TestShell.mainAddress) {
            openBuild(switching: connectionOptions.shortcutItem?.type == "shell.changeBuild")
            return
        }
        let loading = UIViewController()
        loading.view.backgroundColor = .black
        let spinner = UIActivityIndicatorView(style: .large)
        spinner.color = .white
        spinner.center = loading.view.center
        spinner.autoresizingMask = [.flexibleWidth, .flexibleHeight, .flexibleTopMargin, .flexibleBottomMargin]
        loading.view.addSubview(spinner)
        // Keep a cached launch quiet until the manifest confirms there's something to download.
        if shell.localFolder(shell.selected) == nil { spinner.startAnimating() }
        window.rootViewController = loading
        window.makeKeyAndVisible()
        update = Task {
            let next = try? await shell.launchUpdate { event in
                if case .manifest = event { spinner.startAnimating() }
            }
            guard !Task.isCancelled else { return }
            if let next { shell.select(next) }
            openBuild()
        }
        timeout = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 30_000_000_000)
            if !Task.isCancelled { self?.openBuild() }
        }
        #endif
    }

    #if TEST_SHELL
    /// A shortcut or timeout can interrupt a slow download without a late selection replacing the bridge.
    private func openBuild(switching: Bool = false) {
        timeout?.cancel()
        timeout = nil
        update?.cancel()
        update = nil
        let controller = DevServerViewController()
        window?.rootViewController = controller
        window?.makeKeyAndVisible()
        if switching { DispatchQueue.main.async { controller.showBuildSwitcher() } }
    }

    /// Handles the native recovery action even when the web content has failed.
    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem,
                     completionHandler: @escaping (Bool) -> Void) {
        if update != nil { openBuild(switching: true) }
        else { (window?.rootViewController as? DevServerViewController)?.showBuildSwitcher() }
        completionHandler(shortcutItem.type == "shell.changeBuild")
    }
    #endif

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}
