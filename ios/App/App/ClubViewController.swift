import Capacitor
import UIKit

/// The web view with the page, and the app's own plugin beside the ones Capacitor finds by itself.
class ClubViewController: CAPBridgeViewController {
    /// #0B0D11: the ground of the page (`theme-color`), of the launch screen and of `backgroundColor` in capacitor.config.ts.
    static let ground = UIColor(red: 11.0 / 255.0, green: 13.0 / 255.0, blue: 17.0 / 255.0, alpha: 1)

    override func capacitorDidLoad() {
        webView?.underPageBackgroundColor = ClubViewController.ground
        bridge?.registerPluginInstance(PokerClubPlugin())
    }
}
