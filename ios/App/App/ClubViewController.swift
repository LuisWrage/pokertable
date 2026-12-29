import Capacitor
import UIKit

/// The web view with the page, and the app's own plugin beside the ones Capacitor finds by itself.
class ClubViewController: CAPBridgeViewController {
    /// #0B0D11: the ground of the page (`theme-color`), of the launch screen and of `backgroundColor` in capacitor.config.ts.
    static let ground = UIColor(red: 11.0 / 255.0, green: 13.0 / 255.0, blue: 17.0 / 255.0, alpha: 1)

    /// A page that never says it stands is shown as it is after this many seconds, with whatever it has to tell.
    private static let longestCover = 8.0

    /// The launch screen once more, over the web view: it stays until the page behind it is painted.
    private var cover: UIView?

    override func capacitorDidLoad() {
        webView?.underPageBackgroundColor = ClubViewController.ground
        bridge?.registerPluginInstance(PokerClubPlugin())
        coverPage()
    }

    private func coverPage() {
        guard let page = webView else { return }
        let cover = UIView(frame: page.bounds)
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        cover.backgroundColor = ClubViewController.ground
        cover.isUserInteractionEnabled = false
        cover.isAccessibilityElement = false
        // The same picture, size and place as in LaunchScreen.storyboard.
        let emblem = UIImageView(image: UIImage(named: "LaunchEmblem"))
        emblem.contentMode = .scaleAspectFit
        emblem.translatesAutoresizingMaskIntoConstraints = false
        cover.addSubview(emblem)
        NSLayoutConstraint.activate([
            emblem.widthAnchor.constraint(equalToConstant: 120),
            emblem.heightAnchor.constraint(equalToConstant: 120),
            emblem.centerXAnchor.constraint(equalTo: cover.centerXAnchor),
            emblem.centerYAnchor.constraint(equalTo: cover.centerYAnchor)
        ])
        page.addSubview(cover)
        self.cover = cover
        DispatchQueue.main.asyncAfter(deadline: .now() + ClubViewController.longestCover) { [weak self] in self?.uncover() }
    }

    /// The emblem and its ground fade into the page. On the main thread only.
    func uncover() {
        guard let cover else { return }
        self.cover = nil
        UIView.animate(withDuration: 0.35, delay: 0, options: .curveEaseOut, animations: { cover.alpha = 0 }, completion: { _ in cover.removeFromSuperview() })
    }
}
