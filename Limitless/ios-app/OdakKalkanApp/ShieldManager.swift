import Foundation
import Combine

enum SocialTab: String, CaseIterable, Identifiable {
    case instagram
    case youtube
    case tiktok

    var id: String { rawValue }

    var title: String {
        switch self {
        case .instagram: return "Instagram"
        case .youtube: return "YouTube"
        case .tiktok: return "TikTok"
        }
    }

    var systemImage: String {
        switch self {
        case .instagram: return "camera.fill"
        case .youtube: return "play.rectangle.fill"
        case .tiktok: return "music.note"
        }
    }

    var safeStartURL: URL {
        switch self {
        case .instagram:
            return URL(string: "https://www.instagram.com/?variant=following")!
        case .youtube:
            return URL(string: "https://m.youtube.com/feed/subscriptions")!
        case .tiktok:
            return URL(string: "https://www.tiktok.com/following")!
        }
    }
}

final class ShieldManager: ObservableObject {
    static let breakDurationSeconds: TimeInterval = 15 * 60
    static let breakUntilKey = "odak_kalkan_break_until_v1"

    @Published var selectedTab: SocialTab = .instagram
    @Published var showSettingsSheet: Bool = false
    @Published var breakUntilMs: Double = 0
    @Published var remainingSeconds: Int = 0
    @Published var syncNonce: Int = 0

    private var ticker: AnyCancellable?

    var isBreakActive: Bool {
        breakUntilMs > Date().timeIntervalSince1970 * 1000.0
    }

    init() {
        let saved = UserDefaults.standard.double(forKey: Self.breakUntilKey)
        if saved > Date().timeIntervalSince1970 * 1000.0 {
            self.breakUntilMs = saved
        } else {
            UserDefaults.standard.set(0, forKey: Self.breakUntilKey)
            self.breakUntilMs = 0
        }
        updateRemaining()
        startTicker()
    }

    private func startTicker() {
        ticker = Timer.publish(every: 1.0, on: .main, in: .common)
            .autoconnect()
            .sink { [weak self] _ in
                self?.checkExpiryAndUpdate()
            }
    }

    private func checkExpiryAndUpdate() {
        let wasActive = remainingSeconds > 0
        updateRemaining()
        if wasActive && !isBreakActive {
            // 15-minute break just expired: re-lock all WebViews automatically!
            breakUntilMs = 0
            UserDefaults.standard.set(0, forKey: Self.breakUntilKey)
            syncNonce += 1
        }
    }

    private func updateRemaining() {
        let nowMs = Date().timeIntervalSince1970 * 1000.0
        let diff = max(0, breakUntilMs - nowMs)
        remainingSeconds = Int(ceil(diff / 1000.0))
    }

    func startFifteenMinuteBreak() {
        let untilMs = (Date().timeIntervalSince1970 + Self.breakDurationSeconds) * 1000.0
        breakUntilMs = untilMs
        UserDefaults.standard.set(untilMs, forKey: Self.breakUntilKey)
        updateRemaining()
        syncNonce += 1
    }

    func lockImmediately() {
        breakUntilMs = 0
        UserDefaults.standard.set(0, forKey: Self.breakUntilKey)
        updateRemaining()
        syncNonce += 1
    }

    func handleDeepLink(_ url: URL) {
        guard url.scheme?.lowercased() == "odakkalkan" else { return }
        let host = (url.host ?? "").lowercased()
        switch host {
        case "instagram", "ig":
            showSettingsSheet = false
            selectedTab = .instagram
        case "youtube", "yt":
            showSettingsSheet = false
            selectedTab = .youtube
        case "tiktok", "tt":
            showSettingsSheet = false
            selectedTab = .tiktok
        case "settings", "ayarlar", "kalkan":
            showSettingsSheet = true
        default:
            break
        }
    }
}
