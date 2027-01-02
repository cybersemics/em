import Capacitor
import Foundation
import WebKit
import WebviewBackground

/// Storyboard-referenced bridge view controller, included in both debug and release builds.
///
/// It supplies the app's web view: a `NativeHistoryWebView`, which routes iOS native undo/redo gestures
/// (three-finger swipe, shake-to-undo, and the Edit menu) to the web layer as a `nativeHistory` event
/// rather than letting them run against WebKit's own undo stack.
///
/// In debug (development) builds it also registers `DevServerCertPlugin`, which trusts the
/// development server's self-signed certificate. Registration happens in
/// `capacitorDidLoad()` — which Capacitor calls from `loadView()`, *before* the web view
/// loads the server URL in `viewDidLoad()` — so the plugin is in place for the very first
/// TLS challenge.
///
/// Normal release builds keep strict certificate handling. TEST_SHELL builds accept self-signed
/// certificates only for local development hosts and keep the switcher outside the web content.
class DevServerViewController: CAPBridgeViewController {

    #if TEST_SHELL
    /// Chooses the runtime build before Capacitor creates its bridge.
    override func instanceDescriptor() -> InstanceDescriptor {
        let descriptor = super.instanceDescriptor()
        let selected = TestShell.shared.selected
        descriptor.serverURL = selected.address
        if let folder = TestShell.shared.localFolder(selected) {
            descriptor.appLocation = folder
            descriptor.serverURL = nil
        }
        return descriptor
    }

    /// Each PR or standalone server gets persistent WebKit storage, including OPFS.
    override func webViewConfiguration(for instanceConfiguration: InstanceConfiguration) -> WKWebViewConfiguration {
        let configuration = super.webViewConfiguration(for: instanceConfiguration)
        if #available(iOS 17.0, *) {
            configuration.websiteDataStore = WKWebsiteDataStore(forIdentifier: TestShell.shared.selected.storageID)
        }
        return configuration
    }

    /// Opens the switcher from the home-screen quick action; the app itself shows no build controls.
    /// Selecting a build replaces the entire bridge, since a WebKit data store cannot change in place.
    func showBuildSwitcher() {
        guard #available(iOS 17.0, *), presentedViewController == nil else { return }
        // A sheet does not take first responder from the web view, so the keyboard of a thought being edited
        // would stay up over the switcher, and comes back with the app from the home screen. Resigning it here is
        // enough: WebKit does not raise the keyboard again while the sheet is up or after it closes.
        view.endEditing(true)
        let switcher = ShellSwitcher(style: .insetGrouped)
        switcher.onSelect = { [weak self] in
            guard let window = self?.view.window else { return }
            self?.webView?.stopLoading()
            window.rootViewController = DevServerViewController()
        }
        let navigation = UINavigationController(rootViewController: switcher)
        // Always dark, like em, whatever the system appearance. Pushed pages inherit it; ShellSwitcher sets it on what it presents.
        navigation.overrideUserInterfaceStyle = .dark
        present(navigation, animated: true)
    }
    #endif

    override func webView(with frame: CGRect, configuration: WKWebViewConfiguration) -> WKWebView {
        #if TEST_SHELL
        // Capacitor replaces the content controller after webViewConfiguration(for:), so install here.
        configuration.userContentController.add(ShellReadyHandler(), name: "shellReady")
        configuration.userContentController.addUserScript(WKUserScript(source: """
            (() => {
                const ready = () => document.querySelector('[data-app="em"]')?.children.length > 0;
                // Reports the running commit, which em's build names in a meta tag, so the switcher can offer updates.
                const report = () => window.webkit.messageHandlers.shellReady.postMessage(
                    document.querySelector('meta[name="em-commit"]')?.content ?? '');
                if (ready()) { report(); return; }
                const observer = new MutationObserver(() => {
                    if (ready()) { observer.disconnect(); report(); }
                });
                observer.observe(document.documentElement, { childList: true, subtree: true });
            })();
            """, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        #endif
        return NativeHistoryWebView(frame: frame, configuration: configuration)
    }

    #if DEBUG || TEST_SHELL
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(DevServerCertPlugin())
    }
    #endif
}

#if DEBUG || TEST_SHELL
/// Accepts the development server's self-signed certificate.
///
/// Capacitor's `WebViewDelegationHandler` does not trust self-signed certs by default —
/// it routes each WKWebView auth challenge to every registered plugin via
/// `handleWKWebViewURLAuthenticationChallenge`, and rejects the challenge if no plugin
/// handles it. This plugin handles server-trust challenges by trusting the certificate.
///
/// Compiled only for debug or explicitly flagged test shells; shell trust is limited to local hosts.
@objc(DevServerCertPlugin)
public class DevServerCertPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "DevServerCertPlugin"
    public let jsName = "DevServerCert"
    public let pluginMethods: [CAPPluginMethod] = []

    public override func handleWKWebViewURLAuthenticationChallenge(
        _ challenge: URLAuthenticationChallenge,
        completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
    ) -> Bool {
        guard challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
              let serverTrust = challenge.protectionSpace.serverTrust else {
            // Not a server-trust challenge — let other handlers / default behavior apply.
            return false
        }
        #if TEST_SHELL
        guard TestShell.isLocal(challenge.protectionSpace.host.lowercased()) else { return false }
        #endif
        completionHandler(.useCredential, URLCredential(trust: serverTrust))
        return true
    }
}
#endif
