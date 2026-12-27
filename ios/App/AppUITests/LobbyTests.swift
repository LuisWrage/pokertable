import XCTest

/// The app starts into the real lobby. Needs no server.
final class LobbyTests: ClubTestCase {
    @MainActor
    func testLobbyOpensAndItsWaysWork() throws {
        try startInLobby()
        photograph("Lobby")

        try tap(button("Tisch erstellen"), "\"Tisch erstellen\"")
        try see(anything(containing: "Weitere Optionen"), "the form of a new table", within: 10)
        photograph("New table")
        try tap(button("Zurück zur Auswahl"), "the way back from the form")

        try tap(button("Mit Code beitreten"), "\"Mit Code beitreten\"")
        try see(page.textFields.firstMatch, "the field for the code", within: 10)
        photograph("Join with a code")
        try tap(button("Zurück zur Auswahl"), "the way back from the code")

        try canBeTapped(button("Tisch erstellen"), "\"Tisch erstellen\" after coming back", within: 10)
    }

    @MainActor
    func testLobbyWorksOnItsSide() throws {
        try startInLobby()
        XCUIDevice.shared.orientation = .landscapeLeft
        defer { XCUIDevice.shared.orientation = .portrait }

        try wait(15, for: "the app turns with the phone") {
            let size = self.app.frame.size
            return size.width > size.height
        }
        try canBeTapped(button("Tisch erstellen"), "\"Tisch erstellen\" on its side", within: 15)
        try canBeTapped(button("Mit Code beitreten"), "\"Mit Code beitreten\" on its side", within: 15)
        photograph("Lobby on its side")
    }
}
