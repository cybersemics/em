import UIKit
import Capacitor

/// Scene delegate for the app's single window scene.
///
/// UIKit requires apps built against the iOS 27 SDK to adopt the UIScene lifecycle, and traps at
/// launch if they do not. The scene configuration in `Info.plist` names `Main.storyboard`, so UIKit
/// creates the window and installs `DevServerViewController` as its root before `willConnectTo` is
/// called. This delegate must not replace that window: Capacitor's template creates a plain
/// `CAPBridgeViewController` here, which would drop the custom web view and the dev server
/// certificate plugin.
///
/// The URL and user activity callbacks are forwarded to `SceneDelegateProxy` so the App plugin
/// still receives deep links and Universal Links, which arrive here rather than at the
/// `AppDelegate` once a scene is in use.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
        #if TEST_SHELL
        UIApplication.shared.shortcutItems = [UIApplicationShortcutItem(type: "shell.changeBuild", localizedTitle: "Change Build", localizedSubtitle: nil, icon: UIApplicationShortcutIcon(systemImageName: "arrow.triangle.2.circlepath"), userInfo: nil)]
        if connectionOptions.shortcutItem?.type == "shell.changeBuild" {
            DispatchQueue.main.async { (self.window?.rootViewController as? DevServerViewController)?.showBuildSwitcher() }
        }
        #endif
    }

    #if TEST_SHELL
    /// Handles the native recovery action even when the web content has failed.
    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem,
                     completionHandler: @escaping (Bool) -> Void) {
        (window?.rootViewController as? DevServerViewController)?.showBuildSwitcher()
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
