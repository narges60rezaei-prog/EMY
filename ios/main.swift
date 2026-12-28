import UIKit
import WebKit

let home = URL(string: "https://soft98.ir/")!

class ViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private let web = WKWebView()
    private let errorView = UIStackView()
    private var failedURL = home

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        web.scrollView.refreshControl = UIRefreshControl()
        web.scrollView.refreshControl?.addTarget(self, action: #selector(refresh), for: .valueChanged)

        let message = UILabel()
        message.text = "اتصال به سایت برقرار نشد.\nاینترنت را بررسی کنید."
        message.numberOfLines = 0
        message.textAlignment = .center
        let retry = UIButton(type: .system)
        retry.setTitle("تلاش دوباره", for: .normal)
        retry.addTarget(self, action: #selector(retryLoad), for: .touchUpInside)
        errorView.axis = .vertical
        errorView.spacing = 16
        errorView.addArrangedSubview(message)
        errorView.addArrangedSubview(retry)
        errorView.isHidden = true

        for v in [web, errorView] as [UIView] {
            v.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(v)
        }
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: safe.topAnchor),
            web.bottomAnchor.constraint(equalTo: safe.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: safe.trailingAnchor),
            errorView.centerXAnchor.constraint(equalTo: safe.centerXAnchor),
            errorView.centerYAnchor.constraint(equalTo: safe.centerYAnchor)
        ])
        web.load(URLRequest(url: home))
    }

    @objc private func refresh() {
        if web.url == nil { web.load(URLRequest(url: failedURL)) } else { web.reload() }
    }

    @objc private func retryLoad() {
        errorView.isHidden = true
        web.isHidden = false
        web.load(URLRequest(url: failedURL))
    }

    private func openOutside(_ url: URL) {
        if ["http", "https", "mailto", "tg"].contains(url.scheme ?? "") {
            UIApplication.shared.open(url)
        }
    }

    // Links to other sites open in Safari
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, action.targetFrame?.isMainFrame != false else {
            decisionHandler(.allow)
            return
        }
        let host = url.host ?? ""
        if host == "soft98.ir" || host.hasSuffix(".soft98.ir") {
            decisionHandler(.allow)
        } else {
            if action.navigationType == .linkActivated { openOutside(url) }
            decisionHandler(.cancel)
        }
    }

    // Files the web view cannot show are handed to Safari
    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if response.canShowMIMEType {
            decisionHandler(.allow)
        } else {
            if let url = response.response.url { openOutside(url) }
            decisionHandler(.cancel)
        }
    }

    // Links that ask for a new window
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url {
            let host = url.host ?? ""
            if host == "soft98.ir" || host.hasSuffix(".soft98.ir") { webView.load(action.request) }
            else if action.navigationType == .linkActivated { openOutside(url) }
        }
        return nil
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        errorView.isHidden = true
        web.isHidden = false
        web.scrollView.refreshControl?.endRefreshing()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        web.scrollView.refreshControl?.endRefreshing()
        let e = error as NSError
        // Cancelled loads and handed-off downloads are not connection errors
        if e.code == NSURLErrorCancelled || e.domain == "WebKitErrorDomain" { return }
        failedURL = e.userInfo[NSURLErrorFailingURLErrorKey] as? URL ?? home
        web.isHidden = true
        errorView.isHidden = false
    }
}

class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        window = UIWindow(frame: UIScreen.main.bounds)
        window?.rootViewController = ViewController()
        window?.makeKeyAndVisible()
        return true
    }
}

UIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(AppDelegate.self))
