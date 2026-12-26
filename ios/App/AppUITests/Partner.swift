import XCTest

/// The second player: a real browser on the same computer, steered over http (scripts/ios/partner.mjs).
struct Partner {
    struct State: Decodable {
        let seated: Int
        /// Finished hands.
        let hands: Int
        let phase: String
        /// Turns the app ended itself, as the server sees it: time was left on the clock.
        let moves: Int
        /// How often the app was gone from the table and came back.
        let returns: Int
        /// No name sits at two places.
        let mySeatOnce: Bool
        let error: String?
    }

    struct Silent: Error, CustomStringConvertible {
        let description: String
    }

    static let name = "Partner"
    private static let service = "http://localhost:7788"

    /// Opens the table with this code in the browser and sits down there.
    func join(_ code: String) throws {
        let body = try JSONSerialization.data(withJSONObject: ["code": code])
        _ = try ask("POST", "/join", body: body, within: 60)
    }

    func state() throws -> State {
        let state = try JSONDecoder().decode(State.self, from: ask("GET", "/state", body: nil, within: 45))
        if let error = state.error { throw Silent(description: "The partner reports: \(error)") }
        return state
    }

    /// Written by the answer, read after the wait for it.
    private final class Answer: @unchecked Sendable {
        var data: Data?
        var status = 0
        var error: Error?
    }

    private func ask(_ method: String, _ path: String, body: Data?, within seconds: TimeInterval) throws -> Data {
        guard let url = URL(string: Partner.service + path) else { throw Silent(description: "Bad address \(path)") }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: seconds)
        request.httpMethod = method
        request.httpBody = body
        if body != nil { request.setValue("application/json", forHTTPHeaderField: "Content-Type") }

        let answer = Answer()
        let arrived = XCTestExpectation(description: "\(method) \(path)")
        let task = URLSession.shared.dataTask(with: request) { data, response, error in
            answer.data = data
            answer.status = (response as? HTTPURLResponse)?.statusCode ?? 0
            answer.error = error
            arrived.fulfill()
        }
        task.resume()
        guard XCTWaiter.wait(for: [arrived], timeout: seconds + 5) == .completed else {
            task.cancel()
            throw Silent(description: "\(method) \(url) got no answer. Is scripts/ios/partner.mjs running?")
        }
        let text = answer.data.flatMap { String(data: $0, encoding: .utf8) } ?? ""
        guard let data = answer.data, (200..<300).contains(answer.status) else {
            throw Silent(description: "\(method) \(url) answered \(answer.status): \(answer.error?.localizedDescription ?? text)")
        }
        return data
    }
}
