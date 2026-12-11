#if TEST_SHELL
import UIKit

/// A native switcher that remains available even if the loaded web build cannot start.
@available(iOS 17.0, *)
final class ShellSwitcher: UITableViewController, NetServiceBrowserDelegate, NetServiceDelegate {
    private enum Section { case main, nearby, recents, pulls }
    private enum Item {
        case build(ShellBuild)
        case server(name: String, address: String)
        case pull(ShellPull)
        case showMoreRecents
        case showMorePulls
        case status(String)
        case retryPulls
    }

    var onSelect: (() -> Void)?
    private let browser = NetServiceBrowser()
    private var services: [NetService] = []
    private var discovered: [String: String] = [:]
    private var sections: [(Section, [Item])] = []
    private var showAllRecents = false
    private var showAllPulls = false

    override func viewDidLoad() {
        super.viewDidLoad()
        title = "Change Build"
        navigationItem.largeTitleDisplayMode = .never
        navigationItem.leftBarButtonItem = UIBarButtonItem(barButtonSystemItem: .close, target: self, action: #selector(close))
        // Pure black for OLED screens. A sheet is drawn at the elevated level, whose grouped background is grey.
        tableView.backgroundColor = .black
        tableView.register(ShellBuildCell.self, forCellReuseIdentifier: "build")
        tableView.register(ShellSectionHeader.self, forHeaderFooterViewReuseIdentifier: "header")
        tableView.tableHeaderView = makeActions()
        browser.delegate = self
        browser.searchForServices(ofType: "_em-dev._tcp.", inDomain: "local.")
        reload()
        Task {
            await ShellGitHub.shared.loadPulls()
            reload()
        }
        Task {
            await ShellGitHub.shared.loadMainSHA()
            reload()
        }
    }

    /// Sizes the action buttons to their content, which grows with Dynamic Type.
    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        guard let header = tableView.tableHeaderView else { return }
        let height = header.systemLayoutSizeFitting(
            CGSize(width: tableView.bounds.width, height: 0),
            withHorizontalFittingPriority: .required, verticalFittingPriority: .fittingSizeLevel
        ).height
        if header.frame.height != height {
            header.frame.size = CGSize(width: tableView.bounds.width, height: height)
            tableView.tableHeaderView = header
        }
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        if isBeingDismissed || navigationController?.isBeingDismissed == true {
            browser.stop()
            services.forEach { $0.stop() }
        }
    }

    /// Keeps the alerts and the scanner dark like the switcher. A presented alert follows the system appearance,
    /// not the style the navigation controller overrides.
    override func present(_ viewController: UIViewController, animated: Bool, completion: (() -> Void)? = nil) {
        viewController.overrideUserInterfaceStyle = .dark
        super.present(viewController, animated: animated, completion: completion)
    }

    /// Builds the Scan QR, Enter PR and Enter URL buttons above the lists.
    private func makeActions() -> UIView {
        let stack = UIStackView(arrangedSubviews: [
            actionButton("Scan QR", symbol: "qrcode.viewfinder", action: #selector(scan)),
            actionButton("Enter PR", symbol: "number", action: #selector(enterPR)),
            actionButton("Enter URL", symbol: "link.badge.plus", action: #selector(enterURL)),
        ])
        stack.distribution = .fillEqually
        stack.alignment = .fill
        stack.spacing = 10
        stack.translatesAutoresizingMaskIntoConstraints = false
        let container = UIView()
        // The inset grouped sections are inset by the table's layout margins; the buttons line up with them.
        container.preservesSuperviewLayoutMargins = true
        container.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: container.layoutMarginsGuide.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: container.layoutMarginsGuide.trailingAnchor),
            stack.topAnchor.constraint(equalTo: container.topAnchor, constant: 8),
            stack.bottomAnchor.constraint(equalTo: container.bottomAnchor, constant: -4),
        ])
        return container
    }

    /// Creates a tinted button with its symbol above its label, like the actions on a Contacts card.
    private func actionButton(_ title: String, symbol: String, action: Selector) -> UIButton {
        var configuration = UIButton.Configuration.plain()
        configuration.title = title
        configuration.image = UIImage(systemName: symbol, withConfiguration: UIImage.SymbolConfiguration(textStyle: .title2))
        configuration.imagePlacement = .top
        configuration.imagePadding = 6
        configuration.titleLineBreakMode = .byWordWrapping
        configuration.titleAlignment = .center
        configuration.contentInsets = NSDirectionalEdgeInsets(top: 14, leading: 6, bottom: 11, trailing: 6)
        configuration.background.backgroundColor = .secondarySystemGroupedBackground
        configuration.background.cornerRadius = 20
        configuration.cornerStyle = .fixed
        configuration.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { attributes in
            var attributes = attributes
            attributes.font = shellFont(.footnote, weight: .semibold)
            return attributes
        }
        let button = UIButton(configuration: configuration)
        button.addTarget(self, action: action, for: .touchUpInside)
        return button
    }

    /// Rebuilds the sections from the saved builds, nearby servers and GitHub's pull requests.
    private func reload() {
        let shell = TestShell.shared
        // Main always leads; the selected build is checked wherever else it is listed.
        let main = shell.builds.first { $0.address == TestShell.mainAddress }!
        var sections: [(Section, [Item])] = [(.main, [.build(main)])]
        if !discovered.isEmpty {
            sections.append((.nearby, discovered.keys.sorted().map { .server(name: $0, address: discovered[$0]!) }))
        }
        // Selecting a build moves it to the end of the list, so the selected build leads Recents unless it is main.
        // Each deployment of a pull request has its own address, so only its newest one is listed.
        // Dev servers are listed under Nearby while they run; the selected one stays here once it stops advertising.
        var seen = Set<Int>()
        let recents = shell.builds.reversed().filter { build in
            let local = TestShell.isLocal(URL(string: build.address)?.host ?? "")
            let nearby = discovered.values.contains(build.address)
            return build.address != TestShell.mainAddress
                && (!local || (build.address == shell.selected.address && !nearby))
                && (build.pr.map { seen.insert($0).inserted } ?? true)
        }
        if !recents.isEmpty {
            var items = (showAllRecents ? recents : Array(recents.prefix(3))).map(Item.build)
            if !showAllRecents && recents.count > 3 { items.append(.showMoreRecents) }
            sections.append((.recents, items))
        }
        let github = ShellGitHub.shared
        var pullItems: [Item]
        if let pulls = github.pulls {
            pullItems = (showAllPulls ? pulls : Array(pulls.prefix(3))).map(Item.pull)
            if !showAllPulls && pulls.count > 3 { pullItems.append(.showMorePulls) }
            if pulls.isEmpty { pullItems = [.status("No open pull requests.")] }
        } else {
            pullItems = github.pullsError.map { [.status($0), .retryPulls] } ?? [.status("Loading…")]
        }
        sections.append((.pulls, pullItems))
        self.sections = sections
        tableView.reloadData()
    }

    /// Describes a saved build.
    private func row(for build: ShellBuild) -> ShellRow {
        let main = build.address == TestShell.mainAddress
        let url = URL(string: build.address)
        let host = url?.host ?? build.address
        let local = TestShell.isLocal(host)
        let kind: ShellRow.Kind = main ? .branch : build.pr != nil ? .pull : local ? .server : .link
        let selected = build.address == TestShell.shared.selected.address
        // The commit this build would show: a downloaded copy's own, else what the running page reported.
        let current = (build.revision ?? (selected ? TestShell.shared.runningCommit : nil) ?? build.commit).map { String($0.prefix(7)) }
        // Main can fall behind its branch: a download stays on its commit, and a live page keeps running until reloaded.
        let latest = main ? ShellGitHub.shared.mainSHA.map { String($0.prefix(7)) } : nil
        let update = current != nil && latest != nil && current != latest
        return ShellRow(
            kind: kind,
            number: build.pr,
            title: main ? "main" : build.title ?? host,
            status: update ? "Update Available" : build.folder != nil ? "Cached" : nil,
            detail: local ? url.map(hostAndPort) : update ? "\(current!) → \(latest!)" : current ?? latest,
            selected: selected,
            update: update
        )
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
        reload()
    }

    func netServiceBrowser(_ browser: NetServiceBrowser, didRemove service: NetService, moreComing: Bool) {
        discovered.removeValue(forKey: service.name)
        services.removeAll { $0 == service }
        reload()
    }

    override func numberOfSections(in tableView: UITableView) -> Int { sections.count }

    override func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int { sections[section].1.count }

    override func tableView(_ tableView: UITableView, viewForHeaderInSection section: Int) -> UIView? {
        let title: String
        switch sections[section].0 {
        case .main: return nil
        case .nearby: title = "Nearby Dev Servers"
        case .recents: title = "Recents"
        case .pulls: title = "Recently Updated PRs"
        }
        let header = tableView.dequeueReusableHeaderFooterView(withIdentifier: "header") as! ShellSectionHeader
        header.configure(title: title, searching: sections[section].0 == .nearby)
        return header
    }

    override func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let selected = TestShell.shared.selected.address
        switch sections[indexPath.section].1[indexPath.row] {
        case .build(let build):
            return buildCell(indexPath, row(for: build))
        case .server(let name, let address):
            // The dev server script advertises itself as "em (branch)".
            let branch = name.hasPrefix("em (") && name.hasSuffix(")") ? String(name.dropFirst(4).dropLast()) : name
            let row = ShellRow(kind: .server, number: nil, title: branch, status: nil,
                               detail: URL(string: address).map(hostAndPort), selected: address == selected)
            return buildCell(indexPath, row)
        case .pull(let pull):
            let row = ShellRow(kind: .pull, number: pull.number, title: pull.title, status: nil,
                               detail: String(pull.headSHA.prefix(7)), selected: pull.number == TestShell.shared.selected.pr)
            return buildCell(indexPath, row)
        case .showMoreRecents, .showMorePulls:
            return textCell("Show More", color: .tintColor)
        case .retryPulls:
            return textCell("Retry", color: .tintColor)
        case .status(let text):
            let cell = textCell(text, color: .secondaryLabel)
            cell.selectionStyle = .none
            return cell
        }
    }

    /// Dequeues a build row.
    private func buildCell(_ indexPath: IndexPath, _ row: ShellRow) -> UITableViewCell {
        let cell = tableView.dequeueReusableCell(withIdentifier: "build", for: indexPath) as! ShellBuildCell
        cell.configure(row)
        return cell
    }

    /// Creates a plain row whose text lines up with the build titles.
    private func textCell(_ text: String, color: UIColor) -> UITableViewCell {
        let cell = UITableViewCell()
        var content = UIListContentConfiguration.cell()
        content.text = text
        content.textProperties.color = color
        content.directionalLayoutMargins.leading = ShellBuildCell.textInset
        cell.contentConfiguration = content
        cell.separatorInset.left = ShellBuildCell.textInset
        return cell
    }

    override func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        tableView.deselectRow(at: indexPath, animated: true)
        switch sections[indexPath.section].1[indexPath.row] {
        case .build(let build):
            // Previously downloaded files remain usable offline; live servers reload their published content.
            if TestShell.shared.localFolder(build) != nil && !row(for: build).update { activate(build) }
            else {
                let row = row(for: build)
                load((row.number.map { "#\($0) " } ?? "") + row.title) {
                    try self.live(build.address, pr: build.pr, title: build.title, commit: build.commit)
                }
            }
        case .server(let name, let address):
            let branch = name.hasPrefix("em (") && name.hasSuffix(")") ? String(name.dropFirst(4).dropLast()) : name
            load(branch) { try self.live(address, title: branch) }
        case .pull(let pull):
            load("#\(pull.number) \(pull.title)", findingPreview: true) { try await self.preview(pull) }
        case .showMoreRecents:
            showAllRecents = true
            reload()
        case .showMorePulls:
            showAllPulls = true
            reload()
        case .retryPulls:
            ShellGitHub.shared.retryPulls()
            reload()
            Task {
                await ShellGitHub.shared.loadPulls()
                reload()
            }
        case .status:
            break
        }
    }

    @objc private func close() {
        dismiss(animated: true)
    }

    @objc private func scan() {
        let scanner = ShellQRScanner()
        scanner.onCode = { [weak self] code in
            guard let self else { return }
            load(code) { try self.live(code) }
        }
        present(scanner, animated: true)
    }

    /// Opens the newest preview deployment of a pull request by number.
    @objc private func enterPR() {
        let alert = UIAlertController(title: "Enter PR", message: "Open the latest preview of a pull request.", preferredStyle: .alert)
        alert.addTextField { $0.placeholder = "6526"; $0.keyboardType = .numberPad }
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel))
        alert.addAction(UIAlertAction(title: "Open", style: .default) { [weak self] _ in
            guard let self else { return }
            let text = (alert.textFields?[0].text ?? "").trimmingCharacters(in: CharacterSet(charactersIn: "#").union(.whitespaces))
            guard let number = Int(text) else { return showError(ShellError.message("Enter a pull request number.")) }
            load("#\(number)", findingPreview: true) { try await self.preview(ShellGitHub.shared.pull(number: number)) }
        })
        present(alert, animated: true)
    }

    /// Accepts a server address; storage is selected automatically.
    @objc private func enterURL() {
        let alert = UIAlertController(title: "Enter URL", message: "Enter an em build or dev server address.", preferredStyle: .alert)
        alert.addTextField { $0.placeholder = "https://…"; $0.keyboardType = .URL; $0.autocapitalizationType = .none; $0.autocorrectionType = .no }
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel))
        alert.addAction(UIAlertAction(title: "Load", style: .default) { [weak self] _ in
            guard let self else { return }
            let address = alert.textFields?[0].text ?? ""
            load(address) { try self.live(address) }
        })
        present(alert, animated: true)
    }

    /// Validates an address and attaches what the switcher knows about it.
    private func live(_ address: String, pr: Int? = nil, title: String? = nil, commit: String? = nil) throws -> ShellBuild {
        var build = try TestShell.shared.live(address: address.trimmingCharacters(in: .whitespacesAndNewlines))
        build.pr = pr
        build.title = title
        build.commit = commit
        return build
    }

    /// Finds the preview deployment of a pull request's newest commit.
    private func preview(_ pull: ShellPull) async throws -> ShellBuild {
        let address = try await ShellGitHub.shared.previewAddress(sha: pull.headSHA)
        return try live(address, pr: pull.number, title: pull.title, commit: pull.headSHA)
    }

    /// Shows the build being found, downloaded and verified on a page of its own, then opens it.
    private func load(_ subject: String, findingPreview: Bool = false, _ prepare: @escaping () async throws -> ShellBuild) {
        let page = ShellLoadingViewController(
            subject: subject,
            firstStep: findingPreview ? "Find the preview deployment" : "Check the address",
            prepare: prepare
        ) { [weak self] build in self?.activate(build) }
        navigationController?.pushViewController(page, animated: true)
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

/// Formats a server as its host and port, without the scheme.
func hostAndPort(_ url: URL) -> String {
    (url.host ?? url.absoluteString) + (url.port.map { ":\($0)" } ?? "")
}

/// Returns a system font of a text style at another weight, scaled with Dynamic Type.
func shellFont(_ style: UIFont.TextStyle, weight: UIFont.Weight = .regular, monospaced: Bool = false) -> UIFont {
    let size = UIFont.preferredFont(forTextStyle: style, compatibleWith: UITraitCollection(preferredContentSizeCategory: .large)).pointSize
    let font = monospaced ? UIFont.monospacedSystemFont(ofSize: size, weight: weight) : UIFont.systemFont(ofSize: size, weight: weight)
    return UIFontMetrics(forTextStyle: style).scaledFont(for: font)
}

/// Everything a build row shows.
struct ShellRow {
    enum Kind {
        case branch, pull, server, link

        var color: UIColor {
            switch self {
            case .branch: return .systemGreen
            case .pull: return .systemPurple
            case .server: return .systemIndigo
            case .link: return .systemGray
            }
        }

        /// A white glyph for the icon tile. SF Symbols has no Git branch or pull request, so those two are drawn.
        var image: UIImage? {
            switch self {
            case .branch: return Self.glyph { path in
                path.move(to: CGPoint(x: 5, y: 6)); path.addLine(to: CGPoint(x: 5, y: 12))
                path.move(to: CGPoint(x: 13, y: 7))
                path.addCurve(to: CGPoint(x: 5, y: 12), controlPoint1: CGPoint(x: 13, y: 10.5), controlPoint2: CGPoint(x: 5, y: 9.5))
                return [CGPoint(x: 5, y: 4), CGPoint(x: 5, y: 14), CGPoint(x: 13, y: 5)]
            }
            case .pull: return Self.glyph { path in
                path.move(to: CGPoint(x: 5, y: 6)); path.addLine(to: CGPoint(x: 5, y: 12))
                path.move(to: CGPoint(x: 13, y: 12)); path.addLine(to: CGPoint(x: 13, y: 7.5))
                path.addArc(withCenter: CGPoint(x: 10.5, y: 7.5), radius: 2.5, startAngle: 0, endAngle: -.pi / 2, clockwise: false)
                path.addLine(to: CGPoint(x: 8, y: 5))
                path.move(to: CGPoint(x: 10, y: 2.8)); path.addLine(to: CGPoint(x: 8, y: 5)); path.addLine(to: CGPoint(x: 10, y: 7.2))
                return [CGPoint(x: 5, y: 4), CGPoint(x: 5, y: 14), CGPoint(x: 13, y: 14)]
            }
            case .server: return UIImage(systemName: "desktopcomputer")
            case .link: return UIImage(systemName: "link")
            }
        }

        /// Strokes lines and ringed nodes on an 18-point grid, as the design's icons are drawn.
        private static func glyph(_ draw: (UIBezierPath) -> [CGPoint]) -> UIImage {
            UIGraphicsImageRenderer(size: CGSize(width: 18, height: 18)).image { _ in
                let path = UIBezierPath()
                for node in draw(path) { path.append(UIBezierPath(arcCenter: node, radius: 2, startAngle: 0, endAngle: 2 * .pi, clockwise: true)) }
                path.lineWidth = 1.8
                path.lineCapStyle = .round
                path.lineJoinStyle = .round
                UIColor.white.setStroke()
                path.stroke()
            }
        }
    }

    let kind: Kind
    let number: Int?
    let title: String
    let status: String?
    /// A commit's short SHA, or a dev server's host and port, shown under the title.
    let detail: String?
    let selected: Bool
    /// Main has a newer commit than this build is running or has downloaded; choosing it loads the new one.
    var update = false
}

/// A build with its icon and title. Every line wraps rather than truncating.
final class ShellBuildCell: UITableViewCell {
    /// Where row text starts: the icon's inset, its width and the gap after it.
    static let textInset: CGFloat = 16 + 30 + 12

    private let tile = UIView()
    private let symbol = UIImageView()
    private let titleLabel = UILabel()
    private let detailLabel = UILabel()

    override init(style: UITableViewCell.CellStyle, reuseIdentifier: String?) {
        super.init(style: style, reuseIdentifier: reuseIdentifier)
        tile.layer.cornerRadius = 8
        tile.layer.cornerCurve = .continuous
        symbol.tintColor = .white
        symbol.preferredSymbolConfiguration = UIImage.SymbolConfiguration(pointSize: 15, weight: .semibold)
        for label in [titleLabel, detailLabel] {
            label.numberOfLines = 0
            label.adjustsFontForContentSizeCategory = true
        }
        let text = UIStackView(arrangedSubviews: [titleLabel, detailLabel])
        text.axis = .vertical
        text.spacing = 4
        for view in [tile, symbol, text] { view.translatesAutoresizingMaskIntoConstraints = false }
        tile.addSubview(symbol)
        contentView.addSubview(tile)
        contentView.addSubview(text)
        NSLayoutConstraint.activate([
            tile.widthAnchor.constraint(equalToConstant: 30),
            tile.heightAnchor.constraint(equalToConstant: 30),
            tile.leadingAnchor.constraint(equalTo: contentView.leadingAnchor, constant: 16),
            tile.centerYAnchor.constraint(equalTo: contentView.centerYAnchor),
            tile.topAnchor.constraint(greaterThanOrEqualTo: contentView.topAnchor, constant: 12),
            symbol.centerXAnchor.constraint(equalTo: tile.centerXAnchor),
            symbol.centerYAnchor.constraint(equalTo: tile.centerYAnchor),
            text.leadingAnchor.constraint(equalTo: contentView.leadingAnchor, constant: Self.textInset),
            text.trailingAnchor.constraint(equalTo: contentView.layoutMarginsGuide.trailingAnchor),
            text.topAnchor.constraint(equalTo: contentView.topAnchor, constant: 12),
            text.bottomAnchor.constraint(equalTo: contentView.bottomAnchor, constant: -12),
        ])
        separatorInset.left = Self.textInset
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    /// Shows a row's icon, number, title, status, and commit or dev server host.
    func configure(_ row: ShellRow) {
        tile.backgroundColor = row.kind.color
        symbol.image = row.kind.image

        let title = NSMutableAttributedString()
        let headline = shellFont(.headline, weight: .semibold)
        if let number = row.number {
            title.append(NSAttributedString(string: "#\(number) ", attributes: [.font: headline, .foregroundColor: UIColor.secondaryLabel]))
        }
        title.append(NSAttributedString(string: row.title, attributes: [.font: headline, .foregroundColor: UIColor.label]))
        if let status = row.status {
            let color: UIColor = row.update ? .tintColor : .secondaryLabel
            title.append(NSAttributedString(string: " \(status)", attributes: [.font: shellFont(.subheadline), .foregroundColor: color]))
        }
        titleLabel.attributedText = title

        detailLabel.attributedText = row.detail.map {
            NSAttributedString(string: $0, attributes: [.font: shellFont(.caption1, monospaced: true), .foregroundColor: UIColor.secondaryLabel])
        }
        detailLabel.isHidden = row.detail == nil

        accessoryType = row.selected ? .checkmark : .none
    }
}

/// A prominent section title, with a spinner while nearby servers are still being looked for.
final class ShellSectionHeader: UITableViewHeaderFooterView {
    private let label = UILabel()
    private let spinner = UIActivityIndicatorView(style: .medium)

    override init(reuseIdentifier: String?) {
        super.init(reuseIdentifier: reuseIdentifier)
        label.font = shellFont(.title3, weight: .bold)
        label.adjustsFontForContentSizeCategory = true
        label.numberOfLines = 0
        spinner.hidesWhenStopped = true
        let stack = UIStackView(arrangedSubviews: [label, spinner])
        stack.spacing = 8
        stack.alignment = .center
        stack.translatesAutoresizingMaskIntoConstraints = false
        contentView.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: contentView.layoutMarginsGuide.leadingAnchor),
            stack.trailingAnchor.constraint(lessThanOrEqualTo: contentView.layoutMarginsGuide.trailingAnchor),
            stack.topAnchor.constraint(equalTo: contentView.topAnchor, constant: 4),
            stack.bottomAnchor.constraint(equalTo: contentView.bottomAnchor, constant: -8),
        ])
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    /// Sets the title and whether the section is still searching.
    func configure(title: String, searching: Bool) {
        label.text = title
        if searching { spinner.startAnimating() } else { spinner.stopAnimating() }
    }
}
#endif
