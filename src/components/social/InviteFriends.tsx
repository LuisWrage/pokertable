import { useEffect, useRef } from 'react';
import { useDialog } from '../../hooks/useDialog';
import { social, useSocial } from '../../social/socialStore';
import type { Friend } from '../../../shared/social/types';
import { PRESENCE, sortFriends } from '../../social/socialWords';
import HudIcon from '../hud/HudIcon';
import { useAsk } from './FriendActions';

interface Props {
  /** Invite code of this table. */
  table: string;
  copied: boolean;
  onCopy: () => void;
  onClose: () => void;
}

function FriendLine({ friend: f, table }: { friend: Friend; table: string }) {
  const { busy, problem, run } = useAsk(f.name);
  const { party } = useSocial();
  const asked = f.inParty && party?.members.some((m) => m.name === f.name && m.asked);
  return (
    <li>
      <span className="friend-who">
        <span className="friend-name">{f.name}</span>
        <span className={`friend-sub${problem ? ' is-problem' : ''}`}>
          {!problem && <span className={`presence is-${f.presence}`} aria-hidden />}
          {problem ?? (f.busy ? 'Hat gerade keine Zeit' : PRESENCE[f.presence])}
        </span>
      </span>
      {f.inParty ? (
        <span className="friend-state">{asked ? 'Eingeladen' : 'Kommt mit'}</span>
      ) : (
        f.presence === 'online' && !f.busy && (
          <button type="button" className="friend-btn" data-qa="table-invite" disabled={busy} onClick={() => void run(() => social.invite(f.id, { table }))}>
            Einladen
          </button>
        )
      )}
    </li>
  );
}

/** At a running table: friends who are around come over, everybody else gets the link. */
export default function InviteFriends({ table, copied, onCopy, onClose }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const around = sortFriends(useSocial().friends).filter((f) => f.presence !== 'offline' || f.inParty);
  useDialog(panel, true, onClose);
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Element && !panel.current?.contains(e.target) && !e.target.closest('[data-opens-invite]')) onClose();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [onClose]);
  return (
    <div ref={panel} className="invite-window" role="dialog" aria-label="Freunde einladen" tabIndex={-1} data-qa="invite-friends">
      <header className="pw-head">
        <h2 className="pw-name">Freunde einladen</h2>
        <button type="button" className="pw-close" aria-label="Schließen" onClick={onClose}>
          <HudIcon name="close" size={18} stroke={1.6} />
        </button>
      </header>
      {around.length ? (
        <ul className="invite-list">
          {around.map((f) => <FriendLine key={f.id} friend={f} table={table} />)}
        </ul>
      ) : (
        <p className="pw-text">Gerade ist niemand von deinen Freunden online.</p>
      )}
      <button type="button" className="friend-btn is-quiet" data-qa="invite-link" onClick={onCopy} aria-live="polite">
        {copied ? 'Link kopiert' : 'Link kopieren'}
      </button>
    </div>
  );
}
