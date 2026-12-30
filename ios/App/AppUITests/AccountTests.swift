import XCTest

/// Signing in the way a player does it: the app opens the sign-in in the system's own browser window, comes back with a
/// code, and keeps its session in the Keychain. Needs the site on :8787 with its stand-in for Google on :9999
/// (`node scripts/dev.mjs`); a real Google account is never touched.
final class AccountTests: ClubTestCase {
    @MainActor
    func testSignsInStaysSignedInAndSignsOut() throws {
        try startInLobby()
        try tap(button(startingWith: "Anmelden"), "\"Anmelden\" at the top of the lobby")
        try tap(button("Mit Google anmelden"), "\"Mit Google anmelden\"")
        try allowSignIn()
        try see(button("Abmelden"), "the account after signing in", within: 60)
        photograph("Signed in")

        app.terminate()
        try startInLobby()
        try tap(button(startingWith: "Konto"), "\"Konto\": still signed in after a new start", within: 30)
        try see(button("Abmelden"), "the account after a new start", within: 20)
        photograph("Still signed in")

        try tap(button("Abmelden"), "\"Abmelden\"")
        try see(button("Mit Google anmelden"), "the way in again", within: 20)
        app.terminate()
        try startInLobby()
        try see(button(startingWith: "Anmelden"), "a guest after signing out and a new start", within: 20)
    }

    /// iOS asks whether the app may use the site to sign in.
    @MainActor
    private func allowSignIn() throws {
        let system = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let allow = system.alerts.buttons.matching(NSPredicate(format: "label IN %@", ["Continue", "Fortfahren"])).firstMatch
        if !allow.waitForExistence(timeout: 30) { throw stop("iOS did not ask whether the app may sign in") }
        photograph("iOS asks")
        allow.tap()
    }
}
