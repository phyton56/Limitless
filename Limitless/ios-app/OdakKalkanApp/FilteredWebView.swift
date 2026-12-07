import SwiftUI
import WebKit

struct FilteredWebView: UIViewRepresentable {
    let tab: SocialTab
    @ObservedObject var shield: ShieldManager

    func makeCoordinator() -> Coordinator {
        Coordinator(tab: tab, shield: shield)
    }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.websiteDataStore = .default()

        let userContent = WKUserContentController()

        // Inject initial break state before our filter bundle runs
        let bootBreakJS = "try { localStorage.setItem('odak_kalkan_break_until_v1', '\(Int64(shield.breakUntilMs))'); } catch(e) {}"
        userContent.addUserScript(
            WKUserScript(source: bootBreakJS, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )

        if let scriptURL = Bundle.main.url(forResource: "content", withExtension: "js"),
           let scriptSource = try? String(contentsOf: scriptURL, encoding: .utf8) {
            let filterScript = WKUserScript(
                source: scriptSource,
                injectionTime: .atDocumentStart,
                forMainFrameOnly: true
            )
            userContent.addUserScript(filterScript)
        }

        config.userContentController = userContent

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = true
        webView.isOpaque = false
        webView.backgroundColor = UIColor.black
        webView.scrollView.backgroundColor = UIColor.black
        webView.scrollView.contentInsetAdjustmentBehavior = .automatic

        // Native pull-to-refresh
        let refresh = UIRefreshControl()
        refresh.tintColor = .white
        refresh.addTarget(context.coordinator, action: #selector(Coordinator.handleRefresh(_:)), for: .valueChanged)
        webView.scrollView.refreshControl = refresh

        context.coordinator.webView = webView
        webView.load(URLRequest(url: tab.safeStartURL))
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {
        if context.coordinator.lastSyncNonce != shield.syncNonce {
            context.coordinator.lastSyncNonce = shield.syncNonce
            let ms = Int64(shield.breakUntilMs)
            let syncJS = """
            try {
              localStorage.setItem('odak_kalkan_break_until_v1', '\(ms)');
              if (window.__ODAK_KALKAN_INSTANCE__ && window.__ODAK_KALKAN_INSTANCE__.storage) {
                window.__ODAK_KALKAN_INSTANCE__.storage.sync().then(function() {
                  window.__ODAK_KALKAN_INSTANCE__.navGuard.checkNow();
                });
              }
            } catch (e) {}
            """
            webView.evaluateJavaScript(syncJS, completionHandler: nil)

            // If shield just re-locked and user is on a blocked route, force jump back to safe feed
            if !shield.isBreakActive, let current = webView.url, context.coordinator.isForbiddenURL(current) {
                webView.load(URLRequest(url: tab.safeStartURL))
            }
        }
    }

    final class Coordinator: NSObject, WKNavigationDelegate {
        let tab: SocialTab
        let shield: ShieldManager
        weak var webView: WKWebView?
        var lastSyncNonce: Int = 0

        init(tab: SocialTab, shield: ShieldManager) {
            self.tab = tab
            self.shield = shield
            self.lastSyncNonce = shield.syncNonce
        }

        @objc func handleRefresh(_ sender: UIRefreshControl) {
            webView?.reload()
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
                sender.endRefreshing()
            }
        }

        func isForbiddenURL(_ url: URL) -> Bool {
            let path = url.path.lowercased()
            switch tab {
            case .instagram:
                return path == "/explore" || path.hasPrefix("/explore/") || path == "/reels"
            case .youtube:
                return path == "/shorts" || path.hasPrefix("/shorts/")
            case .tiktok:
                return path == "/foryou" || path == "/explore" || path.hasPrefix("/explore/") || path == "/discover"
            }
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            guard let url = navigationAction.request.url else {
                decisionHandler(.allow)
                return
            }

            // Intercept ?odak_ayarlar=1 (e.g. from Instagram Settings menu) to open native SwiftUI Kalkan Ayarları
            if let comps = URLComponents(url: url, resolvingAgainstBaseURL: false),
               comps.queryItems?.contains(where: { $0.name == "odak_ayarlar" && $0.value == "1" }) == true {
                DispatchQueue.main.async {
                    self.shield.showSettingsSheet = true
                }
                decisionHandler(.cancel)
                return
            }

            // Network-layer guard while shield is active
            if !shield.isBreakActive && navigationAction.targetFrame?.isMainFrame == true && isForbiddenURL(url) {
                decisionHandler(.cancel)
                webView.load(URLRequest(url: tab.safeStartURL))
                return
            }

            decisionHandler(.allow)
        }
    }
}
