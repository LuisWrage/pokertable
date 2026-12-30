import { useEffect, useEffectEvent, type ReactNode } from 'react';
import { AnimatePresence, motion, useIsPresent } from 'framer-motion';
import { TOAST } from '../../config/motion';
import type { Navigate } from '../../hooks/useRoute';
import { goToParty } from '../../hooks/useSocialLink';
import { notices, useNotices, type Line } from '../../social/notices';
import { social } from '../../social/socialStore';
import type { FriendRequest, PartyInvite } from '../../../shared/social/types';
import { inviteText, noteText } from '../../social/socialWords';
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

/** Stays until it is answered, or for `ms`: then `onGone` takes it away. It leaves under an `AnimatePresence`. */
export function Plate({ text, children, qa, ms, onGone }: { text: string; children?: ReactNode; qa: string; ms?: number; onGone: () => void }) {
  const present = useIsPresent();
  const gone = useEffectEvent(onGone);
  useEffect(() => {
    if (ms === undefined) return;
    const t = window.setTimeout(() => gone(), ms);
    return () => window.clearTimeout(t);
  }, [ms]);
  return (
    <motion.div {...TOAST} className={`notice${present ? '' : ' is-leaving'}`} data-qa={present ? qa : undefined}>
      <p>{text}</p>
      {children && <div className="notice-buttons">{children}</div>}
    </motion.div>
  );
}

function LinePlate({ line, navigate }: { line: Line; navigate: Navigate }) {
  const { note, key } = line;
  const drop = () => notices.drop(key);
  return (
    <Plate text={noteText(note)} qa={`note-${note.kind}`} ms={note.table ? PLATE_MS : LINE_MS} onGone={drop}>
      {note.table && (
        <>
          <button type="button" className="friend-btn" data-qa="note-follow" onClick={() => { drop(); goToParty(note.table!, navigate); }}>
            Mitkommen
          </button>
          <button type="button" className="friend-btn is-quiet" onClick={drop}>
            Hier bleiben
          </button>
        </>
      )}
    </Plate>
  );
}

function RequestPlate({ request }: { request: FriendRequest }) {
  const { busy, problem, run } = useAsk(request.name);
  const answer = (yes: boolean) => void run(() => social.answerFriend(request.id, yes));
  return (
    <Plate text={problem ?? `${request.name} möchte mit dir befreundet sein.`} qa="notice-request" ms={PLATE_MS} onGone={() => notices.putAside(request.id)}>
      <button type="button" className="friend-btn" data-qa="notice-yes" disabled={busy} onClick={() => answer(true)}>
        Annehmen
      </button>
      <button type="button" className="friend-btn is-quiet" data-qa="notice-no" disabled={busy} onClick={() => answer(false)}>
        Ablehnen
      </button>
    </Plate>
  );
}

function InvitePlate({ invite, navigate, atTable, onJoined }: { invite: PartyInvite; navigate: Navigate; atTable: boolean; onJoined?: () => void }) {
  const accept = useAcceptInvite(invite, navigate, onJoined);
  return (
    <Plate text={accept.problem ?? inviteText(invite)} qa="notice-invite" ms={atTable ? PLATE_MS * 2 : undefined} onGone={() => notices.putAside(invite.id)}>
      <button type="button" className="friend-btn" data-qa="notice-yes" disabled={accept.busy} onClick={() => accept.answer(true)}>
        Annehmen
      </button>
      <button type="button" className="friend-btn is-quiet" data-qa="notice-no" disabled={accept.busy} onClick={() => accept.answer(false)}>
        Ablehnen
      </button>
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
    <AnimatePresence>
      {!listed && invites.map((i) => <InvitePlate key={i.id} invite={i} navigate={navigate} atTable={!!table} onJoined={onJoined} />)}
      {!listed && requests.map((r) => <RequestPlate key={r.id} request={r} />)}
      {lines.filter((l) => !l.note.table || (table && l.note.table !== table)).map((l) => <LinePlate key={l.key} line={l} navigate={navigate} />)}
    </AnimatePresence>
  );
}
