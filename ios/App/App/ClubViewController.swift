import Capacitor
import UIKit

/// The web view with the page, and the app's own plugin beside the ones Capacitor finds by itself.
class ClubViewController: CAPBridgeViewController {
    /// #1D5752: the ground of the page (`theme-color`), of the launch screen and of `backgroundColor` in capacitor.config.ts.
    static let ground = UIColor(red: 29.0 / 255.0, green: 87.0 / 255.0, blue: 82.0 / 255.0, alpha: 1)

    override func capacitorDidLoad() {
        webView?.underPageBackgroundColor = ClubViewController.ground
        bridge?.registerPluginInstance(PokerClubPlugin())
    }
}
