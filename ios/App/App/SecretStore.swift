import Foundation
import Security

/// Keychain of this app. Nothing in it leaves the device: no iCloud, no restore on another phone.
struct SecretStore {
    struct Failure: LocalizedError {
        let status: OSStatus
        var errorDescription: String? {
            let text = SecCopyErrorMessageString(status, nil) as String?
            return "Keychain \(status): \(text ?? "")"
        }
    }

    private let service = "app.pokerclub.secrets"

    func read(_ key: String) throws -> String? {
        var query = item(key)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var found: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &found)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess else { throw Failure(status: status) }
        guard let data = found as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    func write(_ value: String, for key: String) throws {
        let content: [String: Any] = [
            kSecValueData as String: Data(value.utf8),
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        ]
        var status = SecItemUpdate(item(key) as CFDictionary, content as CFDictionary)
        if status == errSecItemNotFound {
            let fresh = item(key).merging(content) { _, new in new }
            status = SecItemAdd(fresh as CFDictionary, nil)
        }
        guard status == errSecSuccess else { throw Failure(status: status) }
    }

    func erase(_ key: String) throws {
        try delete(item(key))
    }

    func eraseAll() throws {
        try delete(all)
    }

    private var all: [String: Any] {
        return [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service
        ]
    }

    private func item(_ key: String) -> [String: Any] {
        var query = all
        query[kSecAttrAccount as String] = key
        return query
    }

    private func delete(_ query: [String: Any]) throws {
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw Failure(status: status) }
    }
}
