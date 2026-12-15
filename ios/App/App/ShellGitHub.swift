#if TEST_SHELL
import Foundation

/// An open pull request and the commit its preview deployment is built from.
struct ShellPull: Codable {
    let number: Int
    let title: String
    let headSHA: String
}

/// Reads the open pull requests and their preview deployments from GitHub, without credentials.
///
/// GitHub limits requests without a token per network, so the list is refreshed at most once a minute and kept
/// across launches, and launch checks skip deployment lookup for unchanged downloads.
@MainActor
final class ShellGitHub {
    static let shared = ShellGitHub()
    private static let api = URL(string: "https://api.github.com/repos/cybersemics/em/")!
    private static let pullsKey = "shell.github.pulls"
    private static let mainKey = "shell.github.main"

    /// The commit at the head of main, read over git rather than the API, so it needs none of the hourly limit.
    private(set) var mainSHA = UserDefaults.standard.string(forKey: mainKey)
    private(set) var pulls: [ShellPull]?
    private(set) var pullsError: String?
    private var pullsLoadedAt: Date?

    /// Shows the last list straight away; it stays when GitHub's limit or the network stops a refresh.
    private init() {
        pulls = UserDefaults.standard.data(forKey: Self.pullsKey).flatMap { try? JSONDecoder().decode([ShellPull].self, from: $0) }
    }

    /// Refreshes the most recently updated open pull requests.
    func loadPulls() async {
        if let loaded = pullsLoadedAt, Date().timeIntervalSince(loaded) < 60 { return }
        pullsLoadedAt = Date()
        do {
            let response: [APIPull] = try await get("pulls?state=open&sort=updated&direction=desc&per_page=20")
            pulls = response.map(\.pull)
            UserDefaults.standard.set(try? JSONEncoder().encode(pulls), forKey: Self.pullsKey)
            pullsError = nil
        } catch {
            pullsLoadedAt = nil
            if pulls == nil { pullsError = error.localizedDescription }
        }
    }

    /// Asks GitHub's git endpoint for main's head with a protocol v2 `ls-refs`, as `git ls-remote` does.
    func loadMainSHA() async {
        var request = URLRequest(url: URL(string: "https://github.com/cybersemics/em.git/git-upload-pack")!)
        request.httpMethod = "POST"
        request.setValue("version=2", forHTTPHeaderField: "Git-Protocol")
        request.setValue("application/x-git-upload-pack-request", forHTTPHeaderField: "Content-Type")
        // Packet lines: a four-digit hex length that counts itself, the payload, then a delimiter and a flush.
        request.httpBody = Data("0014command=ls-refs\n0001001fref-prefix refs/heads/main\n0000".utf8)
        guard let (data, _) = try? await URLSession.shared.data(for: request),
              let text = String(data: data, encoding: .utf8), text.count >= 44 else { return }
        let sha = String(text.dropFirst(4).prefix(40))
        guard sha.allSatisfy(\.isHexDigit), text.contains(" refs/heads/main") else { return }
        mainSHA = sha
        UserDefaults.standard.set(sha, forKey: Self.mainKey)
    }

    /// Clears a failed refresh, so the list is requested again straight away.
    func retryPulls() {
        pullsError = nil
        pullsLoadedAt = nil
    }

    /// Looks up a single pull request, open or closed.
    func pull(number: Int) async throws -> ShellPull {
        let response: APIPull = try await get("pulls/\(number)")
        return response.pull
    }

    /// Only a Vercel preview can take over a PR's persistent store.
    func preview(_ pull: ShellPull) async throws -> ShellBuild {
        let address = try await previewAddress(sha: pull.headSHA)
        var build = try TestShell.shared.live(address: address)
        guard URL(string: build.address)?.host?.hasSuffix("-cybersemics.vercel.app") == true else {
            throw ShellError.message("Unexpected preview address.")
        }
        build.pr = pull.number
        build.title = pull.title
        build.commit = pull.headSHA
        return build
    }

    /// Finds the address of the newest successful preview deployment of a commit.
    private func previewAddress(sha: String) async throws -> String {
        let deployments: [APIDeployment] = try await get("deployments?environment=Preview&sha=\(sha)")
        for deployment in deployments {
            let statuses: [APIDeploymentStatus] = try await get("deployments/\(deployment.id)/statuses")
            if let url = statuses.first(where: { $0.state == "success" })?.environment_url, !url.isEmpty { return url }
        }
        throw ShellError.message("This commit has no finished preview deployment yet.")
    }

    /// Requests a repository API path and decodes the response, passing on GitHub's own message when it fails.
    private func get<T: Decodable>(_ path: String) async throws -> T {
        var request = URLRequest(url: URL(string: path, relativeTo: Self.api)!)
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.timeoutInterval = 6
        request.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        let (data, response) = try await URLSession.shared.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 else {
            let message = (try? JSONDecoder().decode(APIError.self, from: data))?.message
            throw ShellError.message(message ?? "GitHub returned HTTP \(status).")
        }
        return try JSONDecoder().decode(T.self, from: data)
    }
}

private struct APIPull: Decodable {
    struct Head: Decodable { let sha: String }
    let number: Int
    let title: String
    let head: Head

    var pull: ShellPull { ShellPull(number: number, title: title, headSHA: head.sha) }
}

private struct APIError: Decodable { let message: String }
private struct APIDeployment: Decodable { let id: Int }
private struct APIDeploymentStatus: Decodable { let state: String; let environment_url: String? }
#endif
