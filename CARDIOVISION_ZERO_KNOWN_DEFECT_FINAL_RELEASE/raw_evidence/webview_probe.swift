import AppKit
import WebKit

final class Probe: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKScriptMessageHandler {
    private var web: WKWebView!
    private var window: NSWindow!
    private let address = URL(string: CommandLine.arguments[1])!

    func applicationDidFinishLaunching(_ notification: Notification) {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        let controller = configuration.userContentController
        controller.add(self, name: "cardioProbe")
        let js = """
        const probe = (kind, detail) => window.webkit.messageHandlers.cardioProbe.postMessage({kind, detail});
        window.addEventListener('error', event => {
            if (event instanceof ErrorEvent) {
                probe('javascript_error', {message: event.message, filename: event.filename, line: event.lineno});
            } else {
                probe('resource_error', {tag: event.target.tagName, url: event.target.src || event.target.href});
            }
        }, true);
        window.addEventListener('unhandledrejection', event => probe('unhandled_rejection', String(event.reason)));
        const original = console.error.bind(console);
        console.error = (...args) => { probe('console_error', args.map(String)); original(...args); };
        """
        controller.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web = WKWebView(frame: CGRect(x: 0, y: 0, width: 1280, height: 850), configuration: configuration)
        web.navigationDelegate = self
        window = NSWindow(contentRect: web.frame, styleMask: [.titled], backing: .buffered, defer: false)
        window.title = "CardioVision WebView diagnostics"
        window.contentView = web
        window.orderBack(nil)
        web.load(URLRequest(url: address))
        DispatchQueue.main.asyncAfter(deadline: .now() + 12) { self.observeAndExit() }
    }

    func result(_ kind: String, _ detail: Any) {
        let payload: [String: Any] = ["kind":kind, "detail":detail]
        if let data = try? JSONSerialization.data(withJSONObject: payload, options: [.sortedKeys]),
           let text = String(data:data,encoding:.utf8) { print(text); fflush(stdout) }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        if let data = message.body as? [String: Any] {
            result(data["kind"] as? String ?? "message", data["detail"] ?? "")
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { result("navigation_finished", webView.url?.absoluteString ?? "") }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) {
        result("provisional_navigation_failed", error.localizedDescription)
    }

    private func observeAndExit() {
        let js = """
        ({
          title: document.title, readyState: document.readyState, lang: document.documentElement.lang,
          rootChildren: document.getElementById('root')?.childElementCount ?? 0,
          introVisible: !!document.querySelector('[aria-label="Application Cinematic Intro"]'),
          screenText: document.body?.innerText.slice(0, 1100) ?? '',
          resources: performance.getEntriesByType('resource').map(e => new URL(e.name).origin)
        })
        """
        web.evaluateJavaScript(js) { value, error in
            self.result("dom", value ?? error?.localizedDescription ?? "")
            NSApplication.shared.terminate(nil)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { NSApplication.shared.terminate(nil) }
    }
}

let app = NSApplication.shared
let probe = Probe()
app.setActivationPolicy(.accessory)
app.delegate = probe
app.run()
