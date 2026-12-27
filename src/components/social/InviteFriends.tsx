import { useRef } from 'react';
import { useDialog } from '../../hooks/useDialog';
import { social, useSocial } from '../../social/socialStore';
import type { Friend } from '../../../shared/social/types';
import type { Box } from '../../social/placeWindow';
import { PRESENCE, sortFriends } from '../../social/socialWords';
import { rimOf } from '../../../shared/challenges/keepsakes';
import { stoolSrc } from '../../../shared/cosmetics/loadout';
import Avatar from '../ui/Avatar';
import Button from '../ui/Button';
import Tag from '../ui/Tag';
import Window from '../ui/Window';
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
    <li className="ui-row">
      <Avatar name={f.name} rim={f.league ? stoolSrc(rimOf(f.league)) : undefined} here={f.presence !== 'offline'} />
      <span className="ui-row-text">
        <span className="ui-row-name">{f.name}</span>
        {problem ? (
          <span className="friend-note is-problem" role="alert">
            {problem}
          </span>
        ) : (
          <span className={`friend-note presence is-${f.busy ? 'busy' : f.presence}`}>{f.busy ? 'Hat gerade keine Zeit' : PRESENCE[f.presence]}</span>
        )}
      </span>
      {f.inParty ? (
        asked ? <Tag icon="clock">Eingeladen</Tag> : <Tag tone="good" icon="check">Kommt mit</Tag>
      ) : (
        f.presence !== 'table' && !f.busy && (
          <Button kind="friend" size="s" data-qa="table-invite" disabled={busy} onClick={() => void run(() => social.invite(f.id, { table }))}>
            Einladen
          </Button>
        )
      )}
    </li>
  );
}

/** At a running table: friends who are around come over, everybody else gets the link. */
export default function InviteFriends({ table, anchor, keepClear, copied, onCopy, onClose }: Props) {
  const panel = useRef<HTMLElement>(null);
  const around = sortFriends(useSocial().friends);
  useDialog(panel, true, onClose);
  const at = useWindowPlace(panel, anchor, keepClear, '[data-opens-invite]', onClose);
  return (
    <Window
      ref={panel}
      title="Freunde einladen"
      onClose={onClose}
      className={`invite-window${at ? ' is-placed' : ''}`}
      style={at ?? undefined}
      role="dialog"
      tabIndex={-1}
      data-qa="invite-friends"
      actions={
        <Button icon={copied ? 'check' : 'link'} data-qa="invite-link" onClick={onCopy} aria-live="polite">
          {copied ? 'Link kopiert' : 'Link kopieren'}
        </Button>
      }
    >
      {around.length ? (
        <ul className="invite-list">
          {around.map((f) => <FriendLine key={f.id} friend={f} table={table} />)}
        </ul>
      ) : (
        <p>Deine Freundesliste ist noch leer. Den Link kannst du trotzdem verschicken.</p>
      )}
    </Window>
  );
}
