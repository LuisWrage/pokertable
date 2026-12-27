import XCTest

/// Real hands against a second player. Needs the site on :8787 (`node scripts/dev.mjs`, with the app built for
/// APP_SERVER=http://localhost:8787) and scripts/ios/partner.mjs on :7788.
final class HandTests: ClubTestCase {
    private static let player = "Simulator"
    private let partner = Partner()

    @MainActor
    func testPlaysHandsAndKeepsTheSeatInTheBackground() throws {
        try startInLobby()
        let code = try openPrivateTable()
        try sitDown()
        try partner.join(code)
        try tap(button("Hand starten"), "\"Hand starten\", offered to the host once two people sit", within: 30)

        try playUntilNextHand(after: 0)
        XCTAssertGreaterThan(try partner.state().moves, 0, "The app itself played the hand")
        photograph("Second hand")

        XCUIDevice.shared.press(.home)
        // Long enough for iOS to put the app to sleep, which ends its connection.
        _ = app.wait(for: .runningBackgroundSuspended, timeout: 25)
        XCTAssertNotEqual(app.state, .runningForeground, "The app did not go into the background")

        app.activate()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 20), "The app did not come back")
        try see(ownSeat, "the own seat after coming back", within: 40)
        photograph("Back at the table")

        let back = try partner.state()
        try playUntilNextHand(after: back.hands)
        let after = try partner.state()
        XCTAssertGreaterThan(after.moves, back.moves, "The app itself played on after coming back")
        XCTAssertEqual(after.seated, 2, "Two people sit at the table")
        XCTAssertTrue(after.mySeatOnce, "Nobody sits at two places")
        XCTAssertTrue(ownSeat.exists, "The own seat is still there")
        photograph("Played on")
    }

    @MainActor
    func testLinkOpensTheTable() throws {
        guard #available(iOS 16.4, *) else { throw XCTSkip("Tests can open links from iOS 16.4 on") }
        try startInLobby()
        let code = try openPrivateTable()
        try see(button("Platz nehmen"), "the empty table", within: 30)
        try partner.join(code)
        guard let link = URL(string: "pokerclub://room/\(code)") else { throw stop("Bad link for \(code)") }

        // The link starts the app.
        app.terminate()
        app.open(link)
        try see(anything(containing: Partner.name), "the partner at the table, opened by the link", within: 60)
        photograph("Table from a link, cold start")

        // The app stands in the lobby already.
        app.terminate()
        try startInLobby()
        app.open(link)
        try see(anything(containing: Partner.name), "the partner at the table, opened from the lobby by the link", within: 40)
        photograph("Table from a link, warm start")
    }

    // MARK: - At the table

    @MainActor
    private var ownSeat: XCUIElement {
        // "Dein Platz, Host Simulator 1.000: Sticker senden": what the stool shows stands between the two.
        let own = NSPredicate(format: "label BEGINSWITH %@ AND label CONTAINS %@", "Dein Platz, ", HandTests.player)
        return page.descendants(matching: .any).matching(own).firstMatch
    }

    /// The first time the table asks for a name; after that it knows it.
    @MainActor
    private func sitDown() throws {
        try tap(button("Platz nehmen"), "\"Platz nehmen\"", within: 40)
        let field = page.textFields.firstMatch
        try wait(20, for: "a seat, or the question for a name") { field.exists || self.ownSeat.exists }
        if field.exists {
            try tap(field, "the field for the name")
            field.typeText("\(HandTests.player)\n")
        }
        try see(ownSeat, "the own seat", within: 20)
        // iOS may zoom into a field and stay there; then the ends of the table's top line stand outside the screen.
        let menu = button("Menü öffnen")
        try wait(15, for: "the whole table is back on the screen after typing a name") {
            menu.exists && menu.isHittable && self.app.frame.contains(menu.frame)
        }
        photograph("Sat down")
    }

    /// Checks and calls until more than `finished` hands are over and new cards lie on the table.
    @MainActor
    private func playUntilNextHand(after finished: Int) throws {
        var photographed = false
        try wait(240, for: "hand \(finished + 1) is over and the next one is dealt") {
            let state = try self.partner.state()
            let seen = self.look()
            let ownTurn = seen.contains { $0.isButton(named: "Fold") }
            // The buttons of the own turn, or the choices for it while somebody else is thinking.
            let inHand = ownTurn || seen.contains { $0.label.localizedCaseInsensitiveContains("Auto-Check") }
            if state.hands > finished && state.phase == "preflop" && inHand { return true }
            if !photographed && ownTurn {
                self.photograph("Own turn")
                photographed = true
            }
            self.act(on: seen)
            return false
        }
    }

    /// Check, else call, else fold. The turn can pass between the look and the tap, and the page ignores taps on turn
    /// buttons that have only just appeared; the next look sees the table as it is then. The partner tells which moves counted.
    @MainActor
    private func act(on seen: [Seen]) {
        // Floppy explains the game to a new player. His note covers no button, but he says it once and is quiet.
        if let understood = seen.first(where: { $0.isButton(named: "Hab ich verstanden") }) { return touch(understood) }
        guard let fold = seen.first(where: { $0.isButton(named: "Fold") }) else { return }
        let check = seen.first { $0.isButton(named: "Check") }
        let call = seen.first { $0.isButton && $0.label.lowercased().hasPrefix("call") }
        touch(check ?? call ?? fold)
    }
}
