import { feel } from '../../utils/feel';
import { LineIcon } from '../competitive/CompIcon';
import GlideMark from '../ui/GlideMark';
import type { LobbyView } from './lobbyState';

interface Props {
  view: LobbyView;
  /** The destinations of this rail, in display order. */
  views: ReadonlyArray<{ id: LobbyView; label: string }>;
  onNavigate: (view: LobbyView) => void;
  /** A destination that needs an account first: greyed out with a lock, it still opens and says so. */
  lockedView: LobbyView | null;
}

/** The rail of views in the top line: one cell each, and the plate that glides to the open one. */
export default function LobbyNav({ view, views, onNavigate, lockedView }: Props) {
  return (
    <nav className="lc-nav rail" aria-label="Lobby">
      {/* A lock that comes or goes moves the cells too. */}
      <GlideMark at={`${view} ${lockedView}`} />
      {views.map((v) => (
        <button
          type="button"
          key={v.id}
          className={`lc-nav-item${v.id === view ? ' is-active' : ''}${v.id === lockedView ? ' is-locked' : ''}`}
          aria-current={v.id === view ? 'page' : undefined}
          data-qa={`mode-${v.id}`}
          onClick={() => {
            if (v.id !== view) feel('step');
            onNavigate(v.id);
          }}
        >
          <span className="lc-nav-word">{v.label}</span>
          {v.id === lockedView && (
            <>
              <LineIcon name="lock" size={11} />
              <span className="lc-visually-hidden">nur mit Konto</span>
            </>
          )}
        </button>
      ))}
    </nav>
  );
}
