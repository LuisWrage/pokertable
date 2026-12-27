import XCTest

/// The words of the page as the tests need them, and ways to find, tap and photograph them. The page shows up in the
/// accessibility tree of the web view: a button carries its text or its `aria-label`.
class ClubTestCase: XCTestCase {
    struct NotThere: Error, CustomStringConvertible {
        let description: String
    }

    @MainActor lazy var app = XCUIApplication()

    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    // MARK: - Start

    /// A cold start that ends in the lobby. A page that never drew anything has none of its buttons.
    @MainActor
    func startInLobby() throws {
        XCUIDevice.shared.orientation = .portrait
        app.launch()
        // The very first start in a fresh simulator is slow.
        try see(button("Tisch erstellen"), "the button \"Tisch erstellen\" of the lobby", within: 90)
        try see(button("Mit Code beitreten"), "the button \"Mit Code beitreten\" of the lobby", within: 10)
    }

    /// From the lobby to a private table of one's own that nobody sits at yet. Returns its code.
    @MainActor
    func openPrivateTable() throws -> String {
        let options = anything(containing: "Weitere Optionen")
        try tap(button("Tisch erstellen"), "\"Tisch erstellen\"")
        // A crowded runner loses a touch now and then. LobbyTests asks that one is enough.
        if !options.waitForExistence(timeout: 15) { try tap(button("Tisch erstellen"), "\"Tisch erstellen\", once more") }
        // The longest time for a turn: a slow computer must not make the server play for the app.
        try tap(options, "\"Weitere Optionen\"")
        try tap(anything(named: "60"), "60 seconds for a turn")
        try tap(button("Tisch erstellen"), "\"Tisch erstellen\" at the end of the form")
        let enter = button("Zum Tisch")
        try see(enter, "\"Zum Tisch\": the server opened the table", within: 30)
        let shown = page.staticTexts.matching(NSPredicate(format: "label MATCHES %@", ".*CLUB-[A-Z0-9]{5}.*")).firstMatch
        try see(shown, "the code of the new table", within: 10)
        guard let place = shown.label.range(of: "CLUB-[A-Z0-9]{5}", options: .regularExpression) else {
            throw stop("No code in \"\(shown.label)\"")
        }
        let code = String(shown.label[place])
        photograph("Table \(code) is ready")
        try tap(enter, "\"Zum Tisch\"")
        return code
    }

    // MARK: - Finding

    @MainActor
    var page: XCUIElement {
        return app.webViews.firstMatch
    }

    /// The button with exactly this name.
    @MainActor
    func button(_ name: String) -> XCUIElement {
        return page.buttons.matching(NSPredicate(format: "label ==[c] %@", name)).firstMatch
    }

    /// The button whose name starts like this: "Call 5".
    @MainActor
    func button(startingWith start: String) -> XCUIElement {
        return page.buttons.matching(NSPredicate(format: "label BEGINSWITH[c] %@", start)).firstMatch
    }

    /// Anything with this in its name. Buttons that open a menu or stay pressed do not count as buttons everywhere.
    @MainActor
    func anything(containing part: String) -> XCUIElement {
        return page.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] %@", part)).firstMatch
    }

    /// Anything with exactly this name, for example one choice of a row.
    @MainActor
    func anything(named name: String) -> XCUIElement {
        return page.descendants(matching: .any).matching(NSPredicate(format: "label == %@", name)).firstMatch
    }

    // MARK: - One look at a page that moves

    /// Something on the page at the moment of the look.
    struct Seen {
        let label: String
        let frame: CGRect
        let isButton: Bool

        func isButton(named name: String) -> Bool {
            return isButton && label.caseInsensitiveCompare(name) == .orderedSame
        }
    }

    /// Everything with a name that stands on the screen, read in one go. At a table things come and go: an element that is
    /// gone when it is asked for once more would end the test.
    @MainActor
    func look() -> [Seen] {
        guard let tree = try? page.snapshot() else { return [] }
        let screen = tree.frame
        var seen: [Seen] = []
        var pending: [any XCUIElementSnapshot] = [tree]
        while let next = pending.popLast() {
            if !next.label.isEmpty && !next.frame.isEmpty && screen.contains(next.frame) {
                seen.append(Seen(label: next.label, frame: next.frame, isButton: next.elementType == .button))
            }
            pending.append(contentsOf: next.children)
        }
        return seen
    }

    /// Touches the screen where this stood.
    @MainActor
    func touch(_ seen: Seen) {
        app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: seen.frame.midX, dy: seen.frame.midY)).tap()
    }

    // MARK: - Waiting

    @MainActor
    func see(_ element: XCUIElement, _ what: String, within seconds: TimeInterval) throws {
        if !element.waitForExistence(timeout: seconds) { throw stop("Not there after \(Int(seconds)) s: \(what)") }
    }

    /// There, inside the screen and with nothing over it.
    @MainActor
    func canBeTapped(_ element: XCUIElement, _ what: String, within seconds: TimeInterval) throws {
        let ready = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == true AND hittable == true"), object: element)
        if XCTWaiter.wait(for: [ready], timeout: seconds) != .completed { throw stop("Cannot be tapped after \(Int(seconds)) s: \(what)") }
    }

    @MainActor
    func tap(_ element: XCUIElement, _ what: String, within seconds: TimeInterval = 20) throws {
        try canBeTapped(element, what, within: seconds)
        element.tap()
    }

    /// Looks again and again, at most for `seconds`. `look` may also act, for example play a hand on.
    @MainActor
    func wait(_ seconds: TimeInterval, for what: String, until look: () throws -> Bool) throws {
        let end = Date().addingTimeInterval(seconds)
        while try !look() {
            if Date() >= end { throw stop("Did not happen within \(Int(seconds)) s: \(what)") }
            RunLoop.current.run(until: Date().addingTimeInterval(0.3))
        }
    }

    // MARK: - Evidence

    @MainActor
    func photograph(_ name: String) {
        let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        picture.name = name
        picture.lifetime = .keepAlways
        add(picture)
    }

    /// Keeps a picture and the element tree of this moment. To be thrown: the message is the failure of the test.
    @MainActor
    func stop(_ message: String) -> NotThere {
        photograph("Failure")
        let tree = XCTAttachment(string: app.debugDescription)
        tree.name = "Element tree"
        tree.lifetime = .keepAlways
        add(tree)
        return NotThere(description: message)
    }
}
