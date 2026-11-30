import AppKit
import WebKit

private let workbench = URL(string: "http://127.0.0.1:3000/app")!

private func local(_ url: URL) -> Bool {
    url.scheme == workbench.scheme && url.host == workbench.host && url.port == workbench.port
}

final class Desktop: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    private var window: NSWindow!
    private var web: WKWebView!
    private let status = NSTextField(labelWithString: "正在打开 DD Bot…")
    private let retry = NSButton(title: "重新连接", target: nil, action: nil)
    private let overlay = NSStackView()
    private var starter: Process?
    private var attempt = 0

    func applicationDidFinishLaunching(_ notification: Notification) {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        web = WKWebView(frame: NSRect(x: 0, y: 0, width: 1160, height: 780), configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        web.autoresizingMask = [.width, .height]
        window = NSWindow(contentRect: web.bounds, styleMask: [.titled, .closable, .resizable, .miniaturizable],
                          backing: .buffered, defer: false)
        window.title = "DD Bot"
        window.isReleasedWhenClosed = false
        window.minSize = NSSize(width: 560, height: 420)
        let content = NSView(frame: web.bounds)
        content.addSubview(web)
        window.contentView = content
        retry.target = self
        retry.action = #selector(connect)
        overlay.orientation = .vertical
        overlay.spacing = 12
        overlay.addArrangedSubview(status)
        overlay.addArrangedSubview(retry)
        overlay.translatesAutoresizingMaskIntoConstraints = false
        content.addSubview(overlay)
        NSLayoutConstraint.activate([overlay.centerXAnchor.constraint(equalTo: content.centerXAnchor),
                                     overlay.centerYAnchor.constraint(equalTo: content.centerYAnchor)])
        window.center()
        _ = window.setFrameAutosaveName("DDBotWindow")
        installMenu()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        connect()
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        window.makeKeyAndOrderFront(nil)
        return true
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    private func installMenu() {
        let bar = NSMenu()
        func submenu(_ name: String) -> NSMenu {
            let parent = NSMenuItem()
            bar.addItem(parent)
            let menu = NSMenu(title: name)
            parent.submenu = menu
            return menu
        }
        let app = submenu("DD Bot")
        app.addItem(withTitle: "关于 DD Bot", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: "隐藏 DD Bot", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(withTitle: "退出 DD Bot", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let edit = submenu("编辑")
        for (title, selector, key) in [("撤销","undo:","z"), ("重做","redo:","Z"), ("剪切","cut:","x"),
                                       ("复制","copy:","c"), ("粘贴","paste:","v"), ("全选","selectAll:","a")] {
            edit.addItem(withTitle: title, action: Selector(selector), keyEquivalent: key)
        }
        let nav = submenu("工作台")
        for (title, action, key) in [("回到工作台", #selector(home), "1"), ("固定群聊", #selector(rooms), "2"),
                                     ("返回", #selector(back), "["), ("前进", #selector(forward), "]"),
                                     ("刷新", #selector(refresh), "r")] {
            nav.addItem(withTitle: title, action: action, keyEquivalent: key).target = self
        }
        let windows = submenu("窗口")
        windows.addItem(withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windows.addItem(withTitle: "关闭", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        NSApp.windowsMenu = windows
        NSApp.mainMenu = bar
    }

    @objc private func home() { web.load(URLRequest(url: workbench)) }
    @objc private func rooms() { web.load(URLRequest(url: workbench.appendingPathComponent("rooms"))) }
    @objc private func back() { web.goBack() }
    @objc private func forward() { web.goForward() }
    @objc private func refresh() { if web.url == nil || !overlay.isHidden { connect() } else { web.reload() } }

    @objc private func connect() {
        attempt += 1
        let current = attempt
        status.stringValue = "正在连接本机工作台…"
        retry.isHidden = true
        overlay.isHidden = false
        web.isHidden = true
        if let path = Bundle.main.object(forInfoDictionaryKey: "DDBotServiceLauncher") as? String,
           starter?.isRunning != true, FileManager.default.isExecutableFile(atPath: path) {
            let process = Process()
            process.executableURL = URL(fileURLWithPath: path)
            process.standardOutput = FileHandle.nullDevice
            process.standardError = FileHandle.nullDevice
            do { try process.run(); starter = process }
            catch { NSLog("DD Bot: could not start local services: %@", error.localizedDescription) }
        }
        checkReady(current, until: Date().addingTimeInterval(35))
    }

    private func checkReady(_ current: Int, until deadline: Date) {
        // Check both the API and web server. The gateway may already be listening while either warms up.
        let session = URLSession.shared
        func probe(_ path: String, key: String, completion: @escaping (Bool) -> Void) {
            var request = URLRequest(url: URL(string: path, relativeTo: workbench)!.absoluteURL)
            request.cachePolicy = .reloadIgnoringLocalCacheData
            request.timeoutInterval = 2
            session.dataTask(with: request) { data, response, _ in
                let json = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
                completion((response as? HTTPURLResponse)?.statusCode == 200 && json?[key] != nil)
            }.resume()
        }
        probe("/version", key: "build") { webReady in
            probe("/health", key: "protocolVersion") { apiReady in
                DispatchQueue.main.async {
                    guard self.attempt == current else { return }
                    if webReady && apiReady { self.home(); return }
                    if Date() >= deadline {
                        self.showError("未能连接本机服务。请确认工作台已安装并启动。")
                    } else {
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
                            if self.attempt == current { self.checkReady(current, until: deadline) }
                        }
                    }
                }
            }
        }
    }

    private func showError(_ text: String) {
        status.stringValue = text
        overlay.isHidden = false
        retry.isHidden = false
        web.isHidden = true
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        overlay.isHidden = true
        web.isHidden = false
        window.makeFirstResponder(web)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code == NSURLErrorCancelled { return }
        showError("页面暂时无法打开。请重新连接本机工作台。")
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { refresh() }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if action.targetFrame?.isMainFrame == false { decisionHandler(.allow); return }
        if action.shouldPerformDownload && (local(url) || url.scheme == "blob") { decisionHandler(.download); return }
        if local(url) {
            if action.targetFrame == nil { decisionHandler(.cancel); webView.load(action.request) }
            else { decisionHandler(.allow) }
        } else {
            decisionHandler(.cancel)
            if action.navigationType == .linkActivated && ["http", "https", "mailto"].contains(url.scheme ?? "") {
                NSWorkspace.shared.open(url)
            }
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        let disposition = (response.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition") ?? ""
        decisionHandler(response.canShowMIMEType && !disposition.lowercased().hasPrefix("attachment") ? .allow : .download)
    }
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
                  completionHandler: @escaping (URL?) -> Void) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = (suggestedFilename as NSString).lastPathComponent
        panel.beginSheetModal(for: window) { result in completionHandler(result == .OK ? panel.url : nil) }
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.beginSheetModal(for: window) { result in completionHandler(result == .OK ? panel.urls : nil) }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "确定")
        alert.addButton(withTitle: "取消")
        alert.beginSheetModal(for: window) { result in completionHandler(result == .alertFirstButtonReturn) }
    }
}

let app = NSApplication.shared
let desktop = Desktop()
app.setActivationPolicy(.regular)
app.delegate = desktop
app.run()
