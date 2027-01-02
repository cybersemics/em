#if TEST_SHELL
import UIKit

/// What downloading a build reports as it goes.
enum ShellMirrorEvent {
    /// The manifest was read, listing this many files and bytes.
    case manifest(files: Int, bytes: Int64)
    /// A file was downloaded and matched the hash in the manifest.
    case file(path: String, size: Int)
    /// Nothing is downloaded, and the server is opened live for this reason.
    case live(String)
}

/// Shows a build being found, downloaded and verified file by file, then opens it.
@available(iOS 17.0, *)
final class ShellLoadingViewController: UITableViewController {
    private enum State {
        case pending, active, done(String?), skipped(String), failed(String)
    }
    private struct Step {
        let title: String
        var state: State = .pending
    }
    /// The rows of the steps section: each step, with the progress bar under the download step once it starts.
    private enum Row { case step(Int), progress }

    private static let byteFormatter: ByteCountFormatter = {
        let formatter = ByteCountFormatter()
        formatter.countStyle = .file
        return formatter
    }()

    private let subject: String
    private let firstStep: String
    private let prepare: () async throws -> ShellBuild
    private let onReady: (ShellBuild) -> Void
    private var steps: [Step] = []
    private var files: [(path: String, size: Int)] = []
    private var expected: (files: Int, bytes: Int64)?
    private var received: Int64 = 0
    private var task: Task<Void, Never>?

    private var rows: [Row] {
        var rows = steps.indices.map(Row.step)
        if expected != nil { rows.insert(.progress, at: 3) }
        return rows
    }

    init(subject: String, firstStep: String, prepare: @escaping () async throws -> ShellBuild, onReady: @escaping (ShellBuild) -> Void) {
        self.subject = subject
        self.firstStep = firstStep
        self.prepare = prepare
        self.onReady = onReady
        super.init(style: .insetGrouped)
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func viewDidLoad() {
        super.viewDidLoad()
        title = "Loading Build"
        navigationItem.hidesBackButton = true
        // Pure black, like the switcher it is pushed from.
        tableView.backgroundColor = .black
        tableView.register(ShellSectionHeader.self, forHeaderFooterViewReuseIdentifier: "header")
        tableView.register(ShellProgressCell.self, forCellReuseIdentifier: "progress")
        start()
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        // Leaving the page, or closing the sheet, abandons the download; its partial folder is removed.
        if isMovingFromParent || navigationController?.isBeingDismissed == true { task?.cancel() }
    }

    /// Runs every step from the beginning.
    @objc private func start() {
        steps = [
            Step(title: firstStep),
            Step(title: "Read the build manifest"),
            Step(title: "Download and verify files"),
            Step(title: "Open the build"),
        ]
        files = []
        expected = nil
        received = 0
        navigationItem.leftBarButtonItem = UIBarButtonItem(title: "Cancel", style: .plain, target: self, action: #selector(back))
        navigationItem.rightBarButtonItem = nil
        tableView.reloadData()
        task = Task { await run() }
    }

    @objc private func back() {
        task?.cancel()
        navigationController?.popViewController(animated: true)
    }

    /// Finds the server, downloads its files if it publishes a manifest, and hands the build back to open.
    private func run() async {
        do {
            set(0, .active)
            let template = try await prepare()
            set(0, .done(URL(string: template.address).map(hostAndPort)))
            // A preview deployment never changes, so one already downloaded opens without the network.
            if template.pr != nil, let saved = TestShell.shared.builds.first(where: { $0.address == template.address && $0.pr == template.pr && $0.revision == template.commit }),
               TestShell.shared.localFolder(saved) != nil {
                set(1, .skipped("Already downloaded."))
                set(2, .skipped("Already downloaded."))
                return open(saved)
            }
            set(1, .active)
            let build = try await TestShell.shared.mirror(template) { [weak self] event in self?.handle(event) }
            try Task.checkCancellation()
            if let expected { set(2, .done("\(expected.files) files verified.")) }
            open(build)
        } catch {
            guard !Task.isCancelled else { return }
            if let failing = steps.firstIndex(where: { if case .active = $0.state { return true } else { return false } }) {
                set(failing, .failed(error.localizedDescription))
            }
            navigationItem.leftBarButtonItem = UIBarButtonItem(title: "Back", style: .plain, target: self, action: #selector(back))
            navigationItem.rightBarButtonItem = UIBarButtonItem(title: "Try Again", style: .done, target: self, action: #selector(start))
        }
    }

    /// Shows the last step as done, since the sheet closes as the build opens.
    private func open(_ build: ShellBuild) {
        set(3, .done(nil))
        onReady(build)
    }

    /// Advances the steps as the download reports progress.
    private func handle(_ event: ShellMirrorEvent) {
        switch event {
        case .manifest(let count, let bytes):
            steps[1].state = .done("\(count) files, \(Self.byteFormatter.string(fromByteCount: bytes)).")
            steps[2].state = .active
            expected = (count, bytes)
            tableView.reloadData()
        case .live(let reason):
            steps[1].state = .skipped(reason)
            steps[2].state = .skipped("Nothing to download.")
            tableView.reloadData()
        case .file(let path, let size):
            files.insert((path, size), at: 0)
            received += Int64(size)
            if let index = rows.firstIndex(where: { if case .progress = $0 { return true } else { return false } }),
               let cell = tableView.cellForRow(at: IndexPath(row: index, section: 0)) as? ShellProgressCell {
                configure(cell)
            }
            // The first file adds the section; later ones slide in at its top.
            if files.count == 1 { tableView.reloadData() }
            else { tableView.insertRows(at: [IndexPath(row: 0, section: 1)], with: .top) }
            if let header = tableView.headerView(forSection: 1) as? ShellSectionHeader {
                header.configure(title: "Verified Files", searching: false)
            }
        }
    }

    /// Updates one step and redraws the list.
    private func set(_ index: Int, _ state: State) {
        steps[index].state = state
        tableView.reloadData()
    }

    private func configure(_ cell: ShellProgressCell) {
        guard let expected else { return }
        let fraction = expected.bytes > 0 ? Float(received) / Float(expected.bytes) : Float(files.count) / Float(max(expected.files, 1))
        let bytes = "\(Self.byteFormatter.string(fromByteCount: received)) of \(Self.byteFormatter.string(fromByteCount: expected.bytes))"
        cell.configure(progress: fraction, detail: "\(files.count) of \(expected.files) files · \(bytes)")
    }

    override func numberOfSections(in tableView: UITableView) -> Int { files.isEmpty ? 1 : 2 }

    override func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int {
        section == 0 ? rows.count : files.count
    }

    override func tableView(_ tableView: UITableView, viewForHeaderInSection section: Int) -> UIView? {
        let header = tableView.dequeueReusableHeaderFooterView(withIdentifier: "header") as! ShellSectionHeader
        header.configure(title: section == 0 ? subject : "Verified Files", searching: false)
        return header
    }

    override func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        if indexPath.section == 1 { return fileCell(files[indexPath.row]) }
        switch rows[indexPath.row] {
        case .progress:
            let cell = tableView.dequeueReusableCell(withIdentifier: "progress", for: indexPath) as! ShellProgressCell
            configure(cell)
            return cell
        case .step(let index):
            return stepCell(steps[index])
        }
    }

    /// Shows a step with an icon for its state and, when it has one, what it found or why it stopped.
    private func stepCell(_ step: Step) -> UITableViewCell {
        let cell = UITableViewCell()
        cell.selectionStyle = .none
        var content = UIListContentConfiguration.subtitleCell()
        content.text = step.title
        content.secondaryTextProperties.color = .secondaryLabel
        content.secondaryTextProperties.font = shellFont(.footnote)
        let symbol: String
        let color: UIColor
        switch step.state {
        case .pending:
            symbol = "circle"
            color = .tertiaryLabel
            content.textProperties.color = .secondaryLabel
        case .active:
            symbol = "circle.dashed"
            color = .tintColor
            let spinner = UIActivityIndicatorView(style: .medium)
            spinner.startAnimating()
            cell.accessoryView = spinner
        case .done(let detail):
            symbol = "checkmark.circle.fill"
            color = .systemGreen
            content.secondaryText = detail
        case .skipped(let reason):
            symbol = "minus.circle.fill"
            color = .secondaryLabel
            content.secondaryText = reason
        case .failed(let message):
            symbol = "xmark.circle.fill"
            color = .systemRed
            content.secondaryText = message
            content.secondaryTextProperties.color = .systemRed
        }
        content.image = UIImage(systemName: symbol)
        content.imageProperties.tintColor = color
        cell.contentConfiguration = content
        return cell
    }

    /// Shows a verified file's path, wrapped rather than truncated, and its size.
    private func fileCell(_ file: (path: String, size: Int)) -> UITableViewCell {
        let cell = UITableViewCell()
        cell.selectionStyle = .none
        var content = UIListContentConfiguration.subtitleCell()
        content.text = file.path
        content.textProperties.font = shellFont(.footnote, monospaced: true)
        content.textProperties.lineBreakMode = .byCharWrapping
        content.secondaryText = Self.byteFormatter.string(fromByteCount: Int64(file.size))
        content.secondaryTextProperties.color = .secondaryLabel
        content.secondaryTextProperties.font = shellFont(.caption1)
        content.image = UIImage(systemName: "checkmark.circle.fill")
        content.imageProperties.tintColor = .systemGreen
        content.imageProperties.preferredSymbolConfiguration = UIImage.SymbolConfiguration(textStyle: .footnote)
        cell.contentConfiguration = content
        return cell
    }
}

/// A progress bar with a count of files and bytes beneath it.
final class ShellProgressCell: UITableViewCell {
    private let bar = UIProgressView(progressViewStyle: .default)
    private let label = UILabel()

    override init(style: UITableViewCell.CellStyle, reuseIdentifier: String?) {
        super.init(style: style, reuseIdentifier: reuseIdentifier)
        selectionStyle = .none
        label.font = shellFont(.footnote)
        label.adjustsFontForContentSizeCategory = true
        label.textColor = .secondaryLabel
        label.numberOfLines = 0
        let stack = UIStackView(arrangedSubviews: [bar, label])
        stack.axis = .vertical
        stack.spacing = 8
        stack.translatesAutoresizingMaskIntoConstraints = false
        contentView.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: contentView.layoutMarginsGuide.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: contentView.layoutMarginsGuide.trailingAnchor),
            stack.topAnchor.constraint(equalTo: contentView.topAnchor, constant: 14),
            stack.bottomAnchor.constraint(equalTo: contentView.bottomAnchor, constant: -12),
        ])
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    func configure(progress: Float, detail: String) {
        bar.setProgress(progress, animated: true)
        label.text = detail
    }
}
#endif
