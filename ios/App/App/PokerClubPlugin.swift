import AuthenticationServices
import Capacitor
import Foundation
import UIKit

/// What the page needs from the phone and no Capacitor plugin offers. The page's side is `registerPlugin('PokerClub')`.
///
/// Rejections carry a code: `CANCELLED` (the player closed the dialog), `BUSY` (a dialog is open already), `INVALID`
/// (wrong arguments), `KEYCHAIN`, `FAILED`.
@objc(PokerClubPlugin)
class PokerClubPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "PokerClubPlugin"
    let jsName = "PokerClub"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getSecret", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSecret", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "webSignIn", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "appleSignIn", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keepAwake", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "uncover", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pictureFile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "features", returnType: CAPPluginReturnPromise)
    ]

    private static let installedKey = "PokerClubInstalled"
    /// Bytes of a picture. The pictures of the page stay far below.
    private static let maxPicture = 10 * 1024 * 1024

    private let secrets = SecretStore()
    // The open dialog. Read and written on the main thread only; the system does not hold on to either of them.
    private var webSession: ASWebAuthenticationSession?
    private var appleController: ASAuthorizationController?
    private var appleCall: CAPPluginCall?
    /// The page wants the screen to stay on. Read and written on the main thread only.
    private var wantsAwake = false

    override func load() {
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(applyAwake), name: UIApplication.didEnterBackgroundNotification, object: nil)
        center.addObserver(self, selector: #selector(applyAwake), name: UIApplication.didBecomeActiveNotification, object: nil)
        center.addObserver(self, selector: #selector(forgetEarlierInstallation), name: UIApplication.protectedDataDidBecomeAvailableNotification, object: nil)
        forgetEarlierInstallation()
        try? FileManager.default.removeItem(at: pictureFolder)
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    // MARK: - Keychain

    /// The Keychain survives deleting the app, the settings do not: without the mark this installation is new.
    /// On a locked phone the settings may read as empty although they are not, so the question waits.
    @objc private func forgetEarlierInstallation() {
        DispatchQueue.main.async {
            guard UIApplication.shared.isProtectedDataAvailable,
                  !UserDefaults.standard.bool(forKey: PokerClubPlugin.installedKey) else { return }
            do {
                try self.secrets.eraseAll()
                // Notifications of the account that was signed in before do not reach this phone either.
                UIApplication.shared.unregisterForRemoteNotifications()
                UserDefaults.standard.set(true, forKey: PokerClubPlugin.installedKey)
            } catch {
                CAPLog.print("PokerClub: \(error.localizedDescription)")
            }
        }
    }

    @objc func getSecret(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), !key.isEmpty else {
            call.reject("key is missing", "INVALID")
            return
        }
        do {
            let value = try secrets.read(key)
            call.resolve(["value": orNull(value)])
        } catch {
            call.reject(error.localizedDescription, "KEYCHAIN", error)
        }
    }

    @objc func setSecret(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), !key.isEmpty else {
            call.reject("key is missing", "INVALID")
            return
        }
        do {
            if let value = call.getString("value") {
                try secrets.write(value, for: key)
                // Written by this installation, so nothing of an earlier one is left to forget.
                UserDefaults.standard.set(true, forKey: PokerClubPlugin.installedKey)
            } else {
                try secrets.erase(key)
            }
            call.resolve()
        } catch {
            call.reject(error.localizedDescription, "KEYCHAIN", error)
        }
    }

    // MARK: - Sign-in

    /// Google and Discord in the system's own browser dialog, which shares its cookies with Safari.
    @objc func webSignIn(_ call: CAPPluginCall) {
        guard let address = call.getString("url"), let url = URL(string: address), isSafe(url),
              let scheme = call.getString("scheme"), !scheme.isEmpty else {
            call.reject("url or scheme is missing or not allowed", "INVALID")
            return
        }
        DispatchQueue.main.async {
            guard !self.signingIn else {
                call.reject("A sign-in is open already", "BUSY")
                return
            }
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: scheme) { answer, error in
                DispatchQueue.main.async {
                    // Gone already when the dialog could not be opened and the call was answered below.
                    guard self.webSession != nil else { return }
                    self.webSession = nil
                    if let answer = answer {
                        call.resolve(["url": answer.absoluteString])
                    } else if let error = error as? ASWebAuthenticationSessionError, error.code == .canceledLogin {
                        call.reject("The sign-in was closed", "CANCELLED", error)
                    } else {
                        call.reject(error?.localizedDescription ?? "No answer", "FAILED", error)
                    }
                }
            }
            session.presentationContextProvider = self
            session.prefersEphemeralWebBrowserSession = false
            self.webSession = session
            if !session.start() {
                self.webSession = nil
                call.reject("The sign-in could not be opened", "FAILED")
            }
        }
    }

    /// `nonce` is hashed already and comes back as a claim of the token.
    @objc func appleSignIn(_ call: CAPPluginCall) {
        guard let nonce = call.getString("nonce"), !nonce.isEmpty else {
            call.reject("nonce is missing", "INVALID")
            return
        }
        DispatchQueue.main.async {
            guard !self.signingIn else {
                call.reject("A sign-in is open already", "BUSY")
                return
            }
            let request = ASAuthorizationAppleIDProvider().createRequest()
            request.requestedScopes = [.fullName]
            request.nonce = nonce
            let controller = ASAuthorizationController(authorizationRequests: [request])
            controller.delegate = self
            controller.presentationContextProvider = self
            self.appleCall = call
            self.appleController = controller
            controller.performRequests()
        }
    }

    private var signingIn: Bool {
        return webSession != nil || appleController != nil
    }

    private func isSafe(_ url: URL) -> Bool {
        return url.scheme == "https" || (url.scheme == "http" && url.host == "localhost")
    }

    /// The call that waits for Apple, once.
    private func takeAppleCall() -> CAPPluginCall? {
        let call = appleCall
        appleCall = nil
        appleController = nil
        return call
    }

    // MARK: - Screen

    @objc func keepAwake(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? false
        DispatchQueue.main.async {
            self.wantsAwake = on
            self.applyAwake()
            call.resolve()
        }
    }

    @objc private func applyAwake() {
        UIApplication.shared.isIdleTimerDisabled = wantsAwake && UIApplication.shared.applicationState != .background
    }

    // MARK: - Start

    /// The page is painted: the launch screen over it goes.
    @objc func uncover(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            (self.bridge?.viewController as? ClubViewController)?.uncover()
            call.resolve()
        }
    }

    // MARK: - Pictures

    private var pictureFolder: URL {
        return FileManager.default.temporaryDirectory.appendingPathComponent("pictures", isDirectory: true)
    }

    /// Each picture gets a folder of its own, so the share sheet shows the plain name. All of them go at the next start.
    @objc func pictureFile(_ call: CAPPluginCall) {
        guard let text = call.getString("base64"), text.utf8.count <= (PokerClubPlugin.maxPicture + 2) / 3 * 4,
              let data = Data(base64Encoded: text), !data.isEmpty else {
            call.reject("base64 is missing, broken or too long", "INVALID")
            return
        }
        do {
            let folder = pictureFolder.appendingPathComponent(UUID().uuidString, isDirectory: true)
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let file = folder.appendingPathComponent(fileName(call.getString("name") ?? "", for: data), isDirectory: false)
            try data.write(to: file, options: .atomic)
            call.resolve(["uri": file.absoluteString])
        } catch {
            call.reject(error.localizedDescription, "FAILED", error)
        }
    }

    /// Letters, digits, space, - and _ of the wanted name; the ending says what the bytes are.
    private func fileName(_ wanted: String, for data: Data) -> String {
        let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: " -_"))
        let last = (wanted as NSString).lastPathComponent
        let stem = (last as NSString).deletingPathExtension
        let kept = String(String.UnicodeScalarView(stem.unicodeScalars.filter { allowed.contains($0) }))
        let name = String(kept.prefix(60)).trimmingCharacters(in: .whitespaces)
        let ending = data.starts(with: [0xFF, 0xD8, 0xFF]) ? "jpg" : "png"
        return "\(name.isEmpty ? "Poker Club" : name).\(ending)"
    }

    // MARK: - Features

    /// Set by the build settings in ios/features.xcconfig, which reach the app through Info.plist.
    @objc func features(_ call: CAPPluginCall) {
        call.resolve([
            "apple": setting("PCFeatureApple") == "YES",
            "push": setting("PCFeaturePush") == "YES",
            "links": setting("PCFeatureLinks") == "YES",
            "sandbox": setting("PCPushEnvironment") == "development"
        ])
    }

    private func setting(_ name: String) -> String? {
        return Bundle.main.object(forInfoDictionaryKey: name) as? String
    }

    private func orNull(_ text: String?) -> Any {
        if let text = text, !text.isEmpty { return text }
        return NSNull()
    }
}

extension PokerClubPlugin: ASWebAuthenticationPresentationContextProviding {
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        return bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }
}

extension PokerClubPlugin: ASAuthorizationControllerPresentationContextProviding {
    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        return bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }
}

extension PokerClubPlugin: ASAuthorizationControllerDelegate {
    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let call = takeAppleCall() else { return }
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let token = credential.identityToken.flatMap({ String(data: $0, encoding: .utf8) }),
              let code = credential.authorizationCode.flatMap({ String(data: $0, encoding: .utf8) }) else {
            call.reject("Apple sent no token", "FAILED")
            return
        }
        // Apple tells the name only the first time somebody signs in to this app.
        let name = credential.fullName.map { PersonNameComponentsFormatter().string(from: $0) }
        call.resolve([
            "identityToken": token,
            "authorizationCode": code,
            "name": orNull(name?.trimmingCharacters(in: .whitespacesAndNewlines))
        ])
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        guard let call = takeAppleCall() else { return }
        if let error = error as? ASAuthorizationError, error.code == .canceled {
            call.reject("The sign-in was closed", "CANCELLED", error)
        } else {
            call.reject(error.localizedDescription, "FAILED", error)
        }
    }
}
