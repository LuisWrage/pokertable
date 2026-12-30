import { useRef } from 'react';
import { motion, useIsPresent } from 'framer-motion';
import { WINDOW } from '../../config/motion';
import { useDialog } from '../../hooks/useDialog';
import { social, useSocial } from '../../social/socialStore';
import type { Friend } from '../../../shared/social/types';
import type { Box } from '../../social/placeWindow';
import { presenceLight, sortFriends, stateWord } from '../../social/socialWords';
import HudIcon from '../hud/HudIcon';
import { useAsk } from './FriendActions';
import { useWindowPlace, type KeepClear } from './useWindowPlace';

interface Props {
  /** Invite code of this table. */
  table: string;
  /** The button that was tapped for it. */
  anchor: Box;
  keepClear: KeepClear;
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
          {!problem && <span className={presenceLight(f)} aria-hidden />}
          {problem ?? stateWord(f)}
        </span>
      </span>
      {f.inParty ? (
        <span className="friend-state">{asked ? 'Eingeladen' : 'Kommt mit'}</span>
      ) : (
        f.presence !== 'table' && !f.busy && (
          <button type="button" className={`friend-btn ${f.presence === 'offline' ? 'is-quiet' : 'is-tint'}`} data-qa="table-invite" disabled={busy} onClick={() => void run(() => social.invite(f.id, { table }))}>
            Einladen
          </button>
        )
      )}
    </li>
  );
}

/** At a running table: friends who are around come over, everybody else gets the link. */
export default function InviteFriends({ table, anchor, keepClear, copied, onCopy, onClose }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const { friends, ready } = useSocial();
  const around = sortFriends(friends);
  const present = useIsPresent();
  useDialog(panel, present, onClose);
  const at = useWindowPlace(panel, anchor, keepClear, '[data-opens-invite]', onClose, present);
  return (
    <motion.div {...WINDOW} ref={panel} className={`invite-window${at ? ' is-placed' : ''}${present ? '' : ' is-leaving'}`} style={at ?? undefined} role="dialog" aria-label="Freunde einladen" tabIndex={-1} data-qa={present ? 'invite-friends' : undefined}>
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
      ) : ready ? (
        <p className="pw-text">Du hast noch keine Freunde auf deiner Liste. Schick ihnen den Link.</p>
      ) : (
        <ul className="invite-list" aria-busy="true" aria-label="Freunde werden geladen">
          {[0, 1].map((i) => (
            <li key={i} className="friend-wait" aria-hidden="true">
              <span className="friend-who">
                <span className="friend-bar" />
                <span className="friend-bar is-short" />
              </span>
              <span className="friend-bar is-key" />
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="friend-btn is-quiet" data-qa="invite-link" onClick={onCopy} aria-live="polite">
        {copied ? 'Link kopiert' : 'Link kopieren'}
      </button>
    </motion.div>
  );
}
