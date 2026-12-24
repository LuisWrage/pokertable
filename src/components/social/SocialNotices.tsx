import { useEffect, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { Navigate } from '../../hooks/useRoute';
import { goToParty } from '../../hooks/useSocialLink';
import { notices, useNotices, type Line } from '../../social/notices';
import { social } from '../../social/socialStore';
import type { FriendRequest, PartyInvite } from '../../social/types';
import { inviteText, noteText } from '../../social/words';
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

function useTimeout(ms: number | null, run: () => void) {
  useEffect(() => {
    if (ms === null) return;
    const t = window.setTimeout(run, ms);
    return () => window.clearTimeout(t);
    // The clock starts once per plate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ms]);
}

function Plate({ text, children, qa }: { text: string; children?: ReactNode; qa: string }) {
  return (
    <motion.div className="notice" layout data-qa={qa} initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }}>
      <p>{text}</p>
      {children && <div className="notice-buttons">{children}</div>}
    </motion.div>
  );
}

function LinePlate({ line, navigate }: { line: Line; navigate: Navigate }) {
  const { note, key } = line;
  const drop = () => notices.drop(key);
  useTimeout(note.table ? PLATE_MS : LINE_MS, drop);
  return (
    <Plate text={noteText(note)} qa={`note-${note.kind}`}>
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
  useTimeout(PLATE_MS, () => notices.putAside(request.id));
  const answer = (yes: boolean) => void run(() => social.answerFriend(request.id, yes));
  return (
    <Plate text={problem ?? `${request.name} möchte mit dir befreundet sein`} qa="notice-request">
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
  useTimeout(atTable ? PLATE_MS * 2 : null, () => notices.putAside(invite.id));
  return (
    <Plate text={accept.problem ?? inviteText(invite)} qa="notice-invite">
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
    <AnimatePresence initial={false}>
      {!listed && invites.map((i) => <InvitePlate key={i.id} invite={i} navigate={navigate} atTable={!!table} onJoined={onJoined} />)}
      {!listed && requests.map((r) => <RequestPlate key={r.id} request={r} />)}
      {lines.filter((l) => !l.note.table || (table && l.note.table !== table)).map((l) => <LinePlate key={l.key} line={l} navigate={navigate} />)}
    </AnimatePresence>
  );
}
