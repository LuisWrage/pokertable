import type { ReactNode } from 'react';
import { AnimatePresence } from 'framer-motion';
import type { Navigate } from '../../hooks/useRoute';
import { goToParty } from '../../hooks/useSocialLink';
import { notices, useNotices, type Line } from '../../social/notices';
import { social } from '../../social/socialStore';
import type { FriendRequest, PartyInvite } from '../../../shared/social/types';
import { inviteText, noteText } from '../../social/socialWords';
import Button from '../ui/Button';
import type { IconName } from '../ui/Icon';
import IconButton from '../ui/IconButton';
import Toast from '../ui/Toast';
import { useAsk } from './FriendActions';

interface Props {
  navigate: Navigate;
  /** Invite code of the table somebody is at. */
  table?: string;
  /** The list of friends is open and shows requests and invitations itself. */
  listed?: boolean;
  /** An invitation was accepted that has no table yet. */
  onJoined?: () => void;
}

const LINE_MS = 5000;
/** At a table nothing stays in the way for long: what is not answered waits in the list of friends. */
const PLATE_MS = 14_000;

/**
 * A strip that asks something, in one row and as flat as its button: at a table the name and the cards of the player above
 * stay in sight. It stays until it is answered, or for `ms`: then it leaves by itself.
 */
export function Plate({ text, children, icon = 'friends', qa, ms, onGone }: { text: string; children?: ReactNode; icon?: IconName; qa: string; ms?: number; onGone: () => void }) {
  return (
    <div className="social-plate">
      <Toast tone="good" icon={icon} qa={qa} ms={ms} onGone={ms === undefined ? undefined : onGone} actions={children}>
        {text}
      </Toast>
    </div>
  );
}

function LinePlate({ line, navigate }: { line: Line; navigate: Navigate }) {
  const { note, key } = line;
  const drop = () => notices.drop(key);
  return (
    <Plate text={noteText(note)} qa={`note-${note.kind}`} ms={note.table ? PLATE_MS : LINE_MS} onGone={drop}>
      {note.table && (
        <>
          <Button kind="friend" size="s" data-qa="note-follow" onClick={() => { drop(); goToParty(note.table!, navigate); }}>
            Mitkommen
          </Button>
          <IconButton icon="close" size={20} label="Hier bleiben" onClick={drop} />
        </>
      )}
    </Plate>
  );
}

/** Yes in words, no as the cross at the end of the strip. */
function Answer({ name, busy, answer }: { name: string; busy: boolean; answer: (yes: boolean) => void }) {
  return (
    <>
      <Button kind="friend" size="s" data-qa="notice-yes" aria-label={`Annehmen: ${name}`} aria-disabled={busy} onClick={() => answer(true)}>
        Annehmen
      </Button>
      <IconButton icon="close" size={20} label={`Ablehnen: ${name}`} data-qa="notice-no" aria-disabled={busy} onClick={() => answer(false)} />
    </>
  );
}

function RequestPlate({ request }: { request: FriendRequest }) {
  const { busy, problem, run } = useAsk(request.name);
  return (
    <Plate text={problem ?? `${request.name} möchte mit dir befreundet sein`} icon="friend-add" qa="notice-request" ms={PLATE_MS} onGone={() => notices.putAside(request.id)}>
      <Answer name={request.name} busy={busy} answer={(yes) => void run(() => social.answerFriend(request.id, yes))} />
    </Plate>
  );
}

function InvitePlate({ invite, navigate, atTable, onJoined }: { invite: PartyInvite; navigate: Navigate; atTable: boolean; onJoined?: () => void }) {
  const { busy, problem, answer } = useAcceptInvite(invite, navigate, onJoined);
  return (
    <Plate text={problem ?? inviteText(invite)} qa="notice-invite" ms={atTable ? PLATE_MS * 2 : undefined} onGone={() => notices.putAside(invite.id)}>
      <Answer name={invite.from} busy={busy} answer={answer} />
    </Plate>
  );
}

/** Yes leads straight to the table when the party is at one. */
export function useAcceptInvite(invite: PartyInvite, navigate: Navigate, onJoined?: () => void) {
  const { busy, problem, run } = useAsk(invite.from);
  const answer = (yes: boolean) =>
    void run(() => social.answerInvite(invite.id, yes)).then((ok) => {
      if (!ok || !yes) return;
      const table = social.get().party?.table;
      if (table) goToParty(table, navigate);
      else onJoined?.();
    });
  return { busy, problem, answer };
}

/** Lines and plates about friends and parties. The screen decides where they stand. */
export default function SocialNotices({ navigate, table, listed = false, onJoined }: Props) {
  const { lines, requests, invites } = useNotices();
  return (
    <AnimatePresence initial={false}>
      {!listed && invites.map((i) => <InvitePlate key={`invite-${i.id}`} invite={i} navigate={navigate} atTable={!!table} onJoined={onJoined} />)}
      {!listed && requests.map((r) => <RequestPlate key={`request-${r.id}`} request={r} />)}
      {lines.filter((l) => !l.note.table || (table && l.note.table !== table)).map((l) => <LinePlate key={l.key} line={l} navigate={navigate} />)}
    </AnimatePresence>
  );
}
