import { feel } from '../../utils/feel';
import LobbyIcon, { type LobbyIconName } from './LobbyIcons';
import { isTableView, PAGE_VIEWS, type LobbyView } from './lobbyState';

interface Props {
  view: LobbyView;
  onNavigate: (view: LobbyView) => void;
  /** The play view that was open last: "Spielen" leads back to it. */
  playView: LobbyView;
}

const ICONS: Partial<Record<LobbyView, LobbyIconName>> = { challenges: 'challenges', rangliste: 'ranking', shop: 'atelier' };

/** The destinations at the foot of a phone held upright (lobbyNav.css): playing, and the pages that are read. */
export default function LobbyTabs({ view, onNavigate, playView }: Props) {
  const playing = isTableView(view);
  const tabs = [
    { qa: 'tab-play', label: 'Spielen', icon: 'play' as const, to: playing ? view : playView, open: playing },
    ...PAGE_VIEWS.map((v) => ({ qa: `mode-${v.id}`, label: v.label, icon: ICONS[v.id] ?? 'play', to: v.id, open: v.id === view })),
  ];
  return (
    <nav className="lc-tabs" aria-label="Bereiche" data-qa="lobby-tabs">
      {tabs.map((tab) => (
        <button
          type="button"
          key={tab.qa}
          className="lc-tab"
          aria-current={tab.open ? 'page' : undefined}
          data-qa={tab.qa}
          onClick={() => {
            if (!tab.open) feel('step');
            onNavigate(tab.to);
          }}
        >
          <LobbyIcon name={tab.icon} size={22} />
          <span>{tab.label}</span>
        </button>
      ))}
    </nav>
  );
}
