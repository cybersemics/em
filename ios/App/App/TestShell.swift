#if TEST_SHELL
import Capacitor
import UIKit
import WebKit
import CryptoKit
@preconcurrency import AVFoundation

/// A server and its optional verified download. PR downloads share a local origin across deployments.
struct ShellBuild: Codable {
    var address: String
    var folder: String?
    // Preserve the original store for live URLs. Only downloads have a stable Capacitor origin.
    var storageID: UUID {
        if let pr, folder != nil { return TestShell.storageIdentifier("pr:\(pr)") }
        return TestShell.storageIdentifier(address)
    }
    var revision: String?
    /// The pull request a preview was opened from, for its row in the switcher.
    var pr: Int?
    /// A name for the switcher row: a pull request title or a dev server's branch.
    var title: String?
    /// The commit a pull request's preview was built from, recorded when it was opened.
    var commit: String?
}

/// Native selection and verified local assets, independent of the loaded JavaScript.
@MainActor
final class TestShell {
    static let shared = TestShell()
    nonisolated static let mainAddress: String = {
        guard let config = InstanceDescriptor().pluginConfigurations["TestShell"] as? [String: Any],
              let address = config["mainUrl"] as? String else {
            fatalError("Missing TestShell.mainUrl. Run yarn exec cap copy ios before building.")
        }
        return address
    }()
    var builds: [ShellBuild]
    var selected: ShellBuild { builds.first { $0.address == selectedAddress } ?? builds[0] }
    private var selectedAddress: String
    private(set) var rolledBack = false
    /// The short SHA the selected build reported once it rendered, from em's `em-commit` meta tag.
    private(set) var runningCommit: String?

    /// Starts at published main and restores URL-based selections without exposing storage keys.
    private init() {
        let main = ShellBuild(address: Self.mainAddress)
        builds = UserDefaults.standard.data(forKey: "shell.servers")
            .flatMap { try? JSONDecoder().decode([ShellBuild].self, from: $0) } ?? []
        if !builds.contains(where: { $0.address == Self.mainAddress }) { builds.insert(main, at: 0) }
        selectedAddress = UserDefaults.standard.string(forKey: "shell.selectedServer") ?? Self.mainAddress
        // Keep the original prototype's stores on disk; its keys and bundled choices are no longer used.
        if let data = UserDefaults.standard.data(forKey: "shell.unconfirmedServer"),
           let fallback = try? JSONDecoder().decode(ShellBuild.self, from: data) {
            rolledBack = true
            builds.removeAll { $0.address == fallback.address || (fallback.pr != nil && $0.pr == fallback.pr) }
            builds.append(fallback)
            selectedAddress = fallback.address
            UserDefaults.standard.removeObject(forKey: "shell.unconfirmedServer")
            save()
        }
    }

    /// Commits the server selection before a replacement bridge is created.
    func select(_ build: ShellBuild) {
        UserDefaults.standard.set(try? JSONEncoder().encode(selected), forKey: "shell.unconfirmedServer")
        builds.removeAll { $0.address == build.address || (build.pr != nil && $0.pr == build.pr) }
        builds.append(build)
        selectedAddress = build.address
        runningCommit = nil
        save()
    }

    /// Clears the launch marker only after the selected page has rendered em, and records the commit it reported.
    func confirmLaunch(commit: String?) {
        UserDefaults.standard.removeObject(forKey: "shell.unconfirmedServer")
        runningCommit = commit.flatMap { $0.isEmpty || $0 == "unknown" ? nil : $0 }
    }

    /// Saves only native metadata, never thoughtspace contents.
    func save() {
        UserDefaults.standard.set(try? JSONEncoder().encode(builds), forKey: "shell.servers")
        UserDefaults.standard.set(selectedAddress, forKey: "shell.selectedServer")
    }

    /// Recognizes literal local addresses without trusting public DNS names as private hosts.
    nonisolated static func isLocal(_ host: String) -> Bool {
        if host == "localhost" || host.hasSuffix(".local") { return true }
        let parts = host.split(separator: ".").compactMap { UInt8($0) }
        guard parts.count == 4, host.split(separator: ".").count == 4 else { return false }
        return parts[0] == 127 || parts[0] == 10 || (parts[0] == 192 && parts[1] == 168)
            || (parts[0] == 172 && (16...31).contains(parts[1])) || (parts[0] == 169 && parts[1] == 254)
    }

    /// Accepts explicit em hosts and private development servers, refusing credentials and deep paths.
    nonisolated static func validate(_ address: String) throws -> URL {
        guard let url = URL(string: address), let host = url.host?.lowercased(), let scheme = url.scheme?.lowercased(),
              url.user == nil, url.password == nil, url.query == nil, url.fragment == nil,
              url.path.isEmpty || url.path == "/",
              ["http", "https"].contains(scheme) else {
            throw ShellError.message("Enter a root http(s) address, without credentials or query parameters.")
        }
        let preview = host.hasPrefix("em-") && host.hasSuffix("-cybersemics.vercel.app")
        var components = URLComponents(url: url, resolvingAgainstBaseURL: false)!
        components.scheme = scheme
        components.host = host
        components.path = ""
        if (components.scheme == "https" && components.port == 443) || (components.scheme == "http" && components.port == 80) {
            components.port = nil
        }
        let origin = components.url!
        guard origin.absoluteString == mainAddress || isLocal(host) || (scheme == "https" && preview) else {
            throw ShellError.message("Only \(mainAddress), em previews under cybersemics.vercel.app, and local network addresses are allowed.")
        }
        return origin
    }

    /// Derives a stable persistent store from a PR number or normalized server origin.
    nonisolated static func storageIdentifier(_ address: String) -> UUID {
        let bytes = Array(SHA256.hash(data: Data(address.utf8)).prefix(16))
        return UUID(uuid: (bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7],
                           bytes[8], bytes[9], bytes[10], bytes[11], bytes[12], bytes[13], bytes[14], bytes[15]))
    }

    /// Normalizes a server before attaching any PR metadata.
    func live(address: String) throws -> ShellBuild {
        let address = try Self.validate(address).absoluteString
        return ShellBuild(address: address)
    }

    /// Resolves the selected channel before creating the bridge. A failed check leaves the saved build untouched.
    func launchUpdate(progress: (ShellMirrorEvent) -> Void) async throws -> ShellBuild? {
        let current = selected
        var candidate = current
        if let number = current.pr {
            let pull = try await ShellGitHub.shared.pull(number: number)
            if pull.headSHA == current.commit && (current.folder == nil || localFolder(current) != nil) { return nil }
            candidate = try await ShellGitHub.shared.preview(pull)
        } else if current.address != Self.mainAddress {
            return nil
        }
        let update = try await mirror(candidate, previous: current, progress: progress)
        if update.folder == current.folder && update.address == current.address { return nil }
        // A temporary HTML fallback must never displace a verified offline build.
        if update.folder == nil && localFolder(current) != nil { return nil }
        return update
    }

    /// Downloads to an inactive directory, verifying every file before returning a selectable build.
    func mirror(_ build: ShellBuild, previous: ShellBuild? = nil, progress: (ShellMirrorEvent) -> Void = { _ in }) async throws -> ShellBuild {
        let base = try Self.validate(build.address)
        guard !Self.isLocal(base.host!) else {
            progress(.live("Dev servers always load live."))
            return build
        }
        let configuration = URLSessionConfiguration.ephemeral
        if previous != nil { configuration.timeoutIntervalForRequest = 6 }
        let session = URLSession(configuration: configuration, delegate: ShellDownloadDelegate(), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        let (data, response) = try await session.data(for: URLRequest(url: base.appendingPathComponent("build-manifest.json"), cachePolicy: .reloadIgnoringLocalCacheData))
        guard let response = response as? HTTPURLResponse else { throw ShellError.message("No manifest response.") }
        // Existing deployments rewrite missing files to index.html; those remain live.
        if response.statusCode == 404 || response.value(forHTTPHeaderField: "Content-Type")?.contains("text/html") == true {
            progress(.live("This deployment has no build manifest, so it loads live and needs a network."))
            return build
        }
        guard response.statusCode == 200 else { throw ShellError.message("Manifest returned HTTP \(response.statusCode).") }
        let manifest = try JSONDecoder().decode(ShellManifest.self, from: data)
        guard !manifest.commit.isEmpty, build.commit == nil || build.commit == manifest.commit,
              !manifest.files.isEmpty, manifest.files.count < 2000,
              manifest.files.contains(where: { $0.path == "index.html" }),
              Set(manifest.files.map(\.path)).count == manifest.files.count,
              manifest.files.allSatisfy({ Self.safePath($0.path) && $0.size >= 0 && $0.size < 50_000_000 }),
              manifest.files.reduce(Int64(0), { $0 + Int64($1.size) }) < 200_000_000 else {
            throw ShellError.message("Invalid build manifest.")
        }
        if let previous, previous.revision == manifest.commit, localFolder(previous) != nil { return previous }
        var mirrored = build
        // A QR code contains just a URL. Confirm its advertised PR against GitHub before sharing a store.
        if build.pr == nil, build.address != Self.mainAddress, let number = manifest.pr,
           let pull = try? await ShellGitHub.shared.pull(number: number), pull.headSHA == manifest.commit,
           let preview = try? await ShellGitHub.shared.preview(pull), preview.address == build.address {
            mirrored = preview
        }
        progress(.manifest(files: manifest.files.count, bytes: manifest.files.reduce(Int64(0), { $0 + Int64($1.size) })))
        let manager = FileManager.default
        let root = try manager.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            .appendingPathComponent("TestShell", isDirectory: true)
        let folder = root.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try manager.createDirectory(at: folder, withIntermediateDirectories: true)
        do {
            for file in manifest.files {
                let (bytes, result) = try await session.data(from: base.appendingPathComponent(file.path))
                guard (result as? HTTPURLResponse)?.statusCode == 200, bytes.count == file.size,
                      SHA256.hash(data: bytes).map({ String(format: "%02x", $0) }).joined() == file.sha256 else {
                    throw ShellError.message("Build verification failed: \(file.path)")
                }
                let target = folder.appendingPathComponent(file.path)
                try manager.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
                try bytes.write(to: target, options: .atomic)
                progress(.file(path: file.path, size: file.size))
            }
        } catch {
            try? manager.removeItem(at: folder)
            throw error
        }
        mirrored.folder = folder.lastPathComponent
        mirrored.revision = manifest.commit
        return mirrored
    }

    /// Keeps a manifest from escaping its staging folder or rewriting a remote URL.
    nonisolated static func safePath(_ path: String) -> Bool {
        !path.isEmpty && !path.hasPrefix("/") && !path.contains("\\") && !path.contains("%")
            && !path.contains(":") && !path.contains("?") && !path.contains("#")
            && path.split(separator: "/", omittingEmptySubsequences: false).allSatisfy { !$0.isEmpty && $0 != "." && $0 != ".." }
    }

    /// Resolves only shell-owned folder names, never a stored arbitrary filesystem path.
    func localFolder(_ build: ShellBuild) -> URL? {
        guard let name = build.folder, UUID(uuidString: name) != nil,
              let root = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first else { return nil }
        let folder = root.appendingPathComponent("TestShell").appendingPathComponent(name)
        return FileManager.default.fileExists(atPath: folder.appendingPathComponent("index.html").path) ? folder : nil
    }
}

struct ShellManifest: Decodable {
    struct File: Decodable { let path: String; let size: Int; let sha256: String }
    let commit: String
    let pr: Int?
    let files: [File]
}

enum ShellError: LocalizedError {
    case message(String)
    var errorDescription: String? { if case let .message(text) = self { return text }; return nil }
}

/// Keeps a download on its selected origin, including Vercel authentication redirects.
final class ShellDownloadDelegate: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

/// Receives a startup signal without retaining the bridge view controller.
final class ShellReadyHandler: NSObject, WKScriptMessageHandler {
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame else { return }
        TestShell.shared.confirmLaunch(commit: message.body as? String)
    }
}

/// Reads the same URL encoded by the existing preview QR code.
final class ShellQRScanner: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    var onCode: ((String) -> Void)?
    private let capture = AVCaptureSession()
    private var preview: AVCaptureVideoPreviewLayer?
    private var finished = false
    private let captureQueue = DispatchQueue(label: "em.shell.camera")

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        let close = UIButton(type: .system)
        close.setTitle("Cancel", for: .normal)
        close.frame = CGRect(x: 20, y: 30, width: 100, height: 50)
        close.addTarget(self, action: #selector(cancel), for: .touchUpInside)
        view.addSubview(close)
        Task { @MainActor in
            guard await AVCaptureDevice.requestAccess(for: .video),
                  let camera = AVCaptureDevice.default(for: .video),
                  let input = try? AVCaptureDeviceInput(device: camera), capture.canAddInput(input) else {
                let label = UILabel(frame: CGRect(x: 20, y: 150, width: 320, height: 120))
                label.numberOfLines = 0
                label.textColor = .white
                label.text = "Camera unavailable. Use Enter address on the simulator, or enable camera access in Settings."
                view.addSubview(label)
                return
            }
            capture.addInput(input)
            let output = AVCaptureMetadataOutput()
            guard capture.canAddOutput(output) else { return }
            capture.addOutput(output)
            output.setMetadataObjectsDelegate(self, queue: .main)
            output.metadataObjectTypes = [.qr]
            let layer = AVCaptureVideoPreviewLayer(session: capture)
            layer.videoGravity = .resizeAspectFill
            layer.frame = view.bounds
            view.layer.insertSublayer(layer, at: 0)
            preview = layer
            // Camera capture work must not block the main thread.
            captureQueue.async { [capture] in capture.startRunning() }
        }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        preview?.frame = view.bounds
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        captureQueue.async { [capture] in capture.stopRunning() }
    }

    @objc private func cancel() { dismiss(animated: true) }

    func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput metadataObjects: [AVMetadataObject], from connection: AVCaptureConnection) {
        guard !finished, let code = (metadataObjects.first as? AVMetadataMachineReadableCodeObject)?.stringValue else { return }
        finished = true
        let completion = onCode
        dismiss(animated: true) { completion?(code) }
    }
}
#endif
