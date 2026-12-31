import Foundation

/// The command line belongs to Blood. The host resolves Foundation URLs,
/// AppKit dimensions and the app's assigned port.
struct Options {
    private struct Start: Encodable { var args: [String]; var defaultURL: String }
    private struct Plan: Decodable {
        let url: String
        let urlGiven, front, background, ignoreOcclusion, manageServer: Bool
        let width, height: Double
        let info: String
        let restart: [String]
    }
    var url: URL
    let size: CGSize?
    let front, background, ignoreOcclusion, manageServer, urlGiven: Bool
    let info: String?
    let restart: [String]

    init(_ args: [String], defaultURL: String? = ProcessInfo.processInfo.environment["PASEO_COMMAND_URL"]) throws {
        let local = URL(string: "http://127.0.0.1:\(AppFlavor.port)/")!
        let request = Start(args: Array(args.dropFirst()), defaultURL: defaultURL ?? local.absoluteString)
        let launch = try BloodEngine.query("kf_startup", request, as: Plan.self)
        let requested = URL(string: launch.url)
        let valid = ["http", "https"].contains(requested?.scheme?.lowercased() ?? "") && requested?.host != nil
        url = valid ? (requested ?? local) : local
        urlGiven = valid && launch.urlGiven
        size = launch.width > 0 && launch.height > 0 ? CGSize(width: launch.width, height: launch.height) : nil
        front = launch.front
        background = launch.background
        ignoreOcclusion = launch.ignoreOcclusion
        manageServer = launch.manageServer
        info = launch.info.isEmpty ? nil : launch.info
        restart = launch.restart
    }
}
