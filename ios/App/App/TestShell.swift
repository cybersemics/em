#if TEST_SHELL
import UIKit
import WebKit
import CryptoKit
@preconcurrency import AVFoundation

/// A server and its optional verified download. Storage belongs to the normalized server URL.
struct ShellBuild: Codable {
    var address: String
    var folder: String?
    var storageID: UUID
    var revision: String?

    var mode: String { folder != nil ? "Available offline" : "Online" }
}

/// Native selection and verified local assets, independent of the loaded JavaScript.
@MainActor
final class TestShell {
    static let shared = TestShell()
    static let mainAddress = "https://main.emthought.space"
    var builds: [ShellBuild]
    var selected: ShellBuild { builds.first { $0.address == selectedAddress } ?? builds[0] }
    private var selectedAddress: String

    /// Starts at published main and restores URL-based selections without exposing storage keys.
    private init() {
        let main = ShellBuild(address: Self.mainAddress, storageID: Self.storageIdentifier(Self.mainAddress))
        builds = UserDefaults.standard.data(forKey: "shell.servers")
            .flatMap { try? JSONDecoder().decode([ShellBuild].self, from: $0) } ?? []
        if !builds.contains(where: { $0.address == Self.mainAddress }) { builds.insert(main, at: 0) }
        selectedAddress = UserDefaults.standard.string(forKey: "shell.selectedServer") ?? Self.mainAddress
        // Keep the original prototype's stores on disk; its keys and bundled choices are no longer used.
        if let data = UserDefaults.standard.data(forKey: "shell.unconfirmedServer"),
           let fallback = try? JSONDecoder().decode(ShellBuild.self, from: data) {
            builds.removeAll { $0.address == fallback.address }
            builds.append(fallback)
            selectedAddress = fallback.address
            UserDefaults.standard.removeObject(forKey: "shell.unconfirmedServer")
            save()
        }
    }

    /// Commits the server selection before a replacement bridge is created.
    func select(_ build: ShellBuild) {
        UserDefaults.standard.set(try? JSONEncoder().encode(selected), forKey: "shell.unconfirmedServer")
        builds.removeAll { $0.address == build.address }
        builds.append(build)
        selectedAddress = build.address
        save()
    }

    /// Clears the launch marker only after the selected page has rendered em.
    func confirmLaunch() {
        UserDefaults.standard.removeObject(forKey: "shell.unconfirmedServer")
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
        guard isLocal(host) || (scheme == "https" && (host == "main.emthought.space" || preview)) else {
            throw ShellError.message("Only main.emthought.space, em previews under cybersemics.vercel.app, and local network addresses are allowed.")
        }
        var components = URLComponents(url: url, resolvingAgainstBaseURL: false)!
        components.scheme = scheme
        components.host = host
        components.path = ""
        if (components.scheme == "https" && components.port == 443) || (components.scheme == "http" && components.port == 80) {
            components.port = nil
        }
        return components.url!
    }

    /// Derives a stable persistent store from the complete normalized server origin.
    nonisolated static func storageIdentifier(_ address: String) -> UUID {
        let bytes = Array(SHA256.hash(data: Data(address.utf8)).prefix(16))
        return UUID(uuid: (bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7],
                           bytes[8], bytes[9], bytes[10], bytes[11], bytes[12], bytes[13], bytes[14], bytes[15]))
    }

    /// Creates a live selection using the same URL identity for main, previews, and dev servers.
    func live(address: String) throws -> ShellBuild {
        let address = try Self.validate(address).absoluteString
        return ShellBuild(address: address, storageID: Self.storageIdentifier(address))
    }

    /// Downloads to an inactive directory, verifying every file before returning a selectable build.
    func mirror(_ build: ShellBuild) async throws -> ShellBuild {
        let base = try Self.validate(build.address)
        guard !Self.isLocal(base.host!) else { return build } // Dev servers are never cached.
        let session = URLSession(configuration: .ephemeral, delegate: ShellDownloadDelegate(), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        let (data, response) = try await session.data(for: URLRequest(url: base.appendingPathComponent("build-manifest.json"), cachePolicy: .reloadIgnoringLocalCacheData))
        guard let response = response as? HTTPURLResponse else { throw ShellError.message("No manifest response.") }
        // Existing deployments rewrite missing files to index.html; those remain live.
        if response.statusCode == 404 || response.value(forHTTPHeaderField: "Content-Type")?.contains("text/html") == true { return build }
        guard response.statusCode == 200 else { throw ShellError.message("Manifest returned HTTP \(response.statusCode).") }
        let manifest = try JSONDecoder().decode(ShellManifest.self, from: data)
        guard !manifest.files.isEmpty, manifest.files.count < 2000,
              manifest.files.contains(where: { $0.path == "index.html" }),
              Set(manifest.files.map(\.path)).count == manifest.files.count,
              manifest.files.allSatisfy({ Self.safePath($0.path) && $0.size >= 0 && $0.size < 50_000_000 }),
              manifest.files.reduce(Int64(0), { $0 + Int64($1.size) }) < 200_000_000 else {
            throw ShellError.message("Invalid build manifest.")
        }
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
            }
        } catch {
            try? manager.removeItem(at: folder)
            throw error
        }
        var mirrored = build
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

/// A native switcher that remains available even if the loaded web build cannot start.
@available(iOS 17.0, *)
final class ShellSwitcher: UITableViewController, NetServiceBrowserDelegate, NetServiceDelegate {
    private let browser = NetServiceBrowser()
    private var services: [NetService] = []
    private var discovered: [String: String] = [:]
    var onSelect: (() -> Void)?
    private var busy = false
    private var loading: Task<Void, Never>?
    private var rows: [ShellBuild] { TestShell.shared.builds }

    override func viewDidLoad() {
        super.viewDidLoad()
        title = "Change Build"
        navigationItem.leftBarButtonItem = UIBarButtonItem(barButtonSystemItem: .close, target: self, action: #selector(close))
        navigationItem.rightBarButtonItems = [
            UIBarButtonItem(barButtonSystemItem: .add, target: self, action: #selector(add)),
            UIBarButtonItem(title: "Scan QR", style: .plain, target: self, action: #selector(scan))
        ]
        browser.delegate = self
        browser.searchForServices(ofType: "_em-dev._tcp.", inDomain: "local.")
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        if isBeingDismissed || navigationController?.isBeingDismissed == true {
            loading?.cancel()
            browser.stop()
            services.forEach { $0.stop() }
        }
    }

    /// Resolves advertised dev servers while retaining their services for removal notifications.
    func netServiceBrowser(_ browser: NetServiceBrowser, didFind service: NetService, moreComing: Bool) {
        services.append(service)
        service.delegate = self
        service.resolve(withTimeout: 5)
    }

    func netServiceDidResolveAddress(_ sender: NetService) {
        guard let host = sender.hostName, sender.port > 0 else { return }
        discovered[sender.name] = "https://\(host.trimmingCharacters(in: CharacterSet(charactersIn: "."))):\(sender.port)"
        tableView.reloadData()
    }

    func netServiceBrowser(_ browser: NetServiceBrowser, didRemove service: NetService, moreComing: Bool) {
        discovered.removeValue(forKey: service.name)
        services.removeAll { $0 == service }
        tableView.reloadData()
    }

    @objc private func scan() {
        guard !busy else { return }
        let scanner = ShellQRScanner()
        scanner.onCode = { [weak self] code in self?.load(address: code) }
        present(scanner, animated: true)
    }

    @objc private func close() {
        loading?.cancel()
        dismiss(animated: true)
    }

    override func numberOfSections(in tableView: UITableView) -> Int { 2 }
    override func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int {
        section == 0 ? rows.count : discovered.count
    }
    override func tableView(_ tableView: UITableView, titleForHeaderInSection section: Int) -> String? {
        section == 0 ? "Servers" : "Nearby dev servers"
    }
    override func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let cell = UITableViewCell(style: .subtitle, reuseIdentifier: nil)
        if indexPath.section == 0 {
            let build = rows[indexPath.row]
            cell.textLabel?.text = build.address
            cell.textLabel?.numberOfLines = 0
            cell.detailTextLabel?.text = build.mode
            cell.accessoryType = build.address == TestShell.shared.selected.address ? .checkmark : .none
        } else {
            let name = discovered.keys.sorted()[indexPath.row]
            cell.textLabel?.text = name
            cell.detailTextLabel?.text = discovered[name]
        }
        return cell
    }

    override func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        guard !busy else { return }
        if indexPath.section == 0 {
            let build = rows[indexPath.row]
            // Previously downloaded files remain usable offline; live servers reload their published content.
            if TestShell.shared.localFolder(build) != nil { activate(build) }
            else { load(address: build.address) }
        } else {
            let name = discovered.keys.sorted()[indexPath.row]
            load(address: discovered[name]!)
        }
    }

    /// Accepts a server address; storage is selected automatically.
    @objc private func add() {
        guard !busy else { return }
        let alert = UIAlertController(title: "Load build", message: "Enter an em build or dev server address.", preferredStyle: .alert)
        alert.addTextField { $0.placeholder = "https://…"; $0.keyboardType = .URL; $0.autocapitalizationType = .none; $0.autocorrectionType = .no }
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel))
        alert.addAction(UIAlertAction(title: "Load", style: .default) { [weak self] _ in
            self?.load(address: alert.textFields?[0].text ?? "")
        })
        present(alert, animated: true)
    }

    /// Verifies a downloadable build before changing the active web view.
    private func load(address: String) {
        busy = true
        title = "Loading build…"
        loading = Task { @MainActor in
            defer { busy = false; title = "Change Build" }
            do {
                let live = try TestShell.shared.live(address: address.trimmingCharacters(in: .whitespacesAndNewlines))
                let build = try await TestShell.shared.mirror(live)
                try Task.checkCancellation()
                activate(build)
            } catch {
                if !Task.isCancelled { showError(error) }
            }
        }
    }

    /// Displays actionable native failures without discarding the current build.
    private func showError(_ error: Error) {
        let alert = UIAlertController(title: "Couldn’t load build", message: error.localizedDescription, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default))
        present(alert, animated: true)
    }

    /// Dismisses before replacing the bridge so old native plugins can release their observers.
    private func activate(_ build: ShellBuild) {
        TestShell.shared.select(build)
        let completion = onSelect
        dismiss(animated: true) { completion?() }
    }
}

/// Receives a startup signal without retaining the bridge view controller.
final class ShellReadyHandler: NSObject, WKScriptMessageHandler {
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame else { return }
        TestShell.shared.confirmLaunch()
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
