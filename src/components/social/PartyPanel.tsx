import { useState, type CSSProperties } from 'react';
import { useAccount } from '../../account/accountStore';
import { useLoadout } from '../../cosmetics/loadoutStore';
import { goToParty } from '../../hooks/useSocialLink';
import type { Navigate } from '../../hooks/useRoute';
import { useTableArt } from '../../hooks/useTableArt';
import { soundEngine } from '../../audio/soundEngine';
import { social, useSocial } from '../../social/socialStore';
import { rimOf } from '../../../shared/challenges/keepsakes';
import { stoolSrc } from '../../../shared/cosmetics/loadout';
import type { Party } from '../../../shared/social/types';
import { createTable } from '../lobby/createTable';
import { stoolSlots } from '../lobby/stageScene';
import { DEFAULT_SETUP } from '../lobby/tableSetup';
import Avatar from '../ui/Avatar';
import Button from '../ui/Button';
import Choice from '../ui/Choice';
import IconButton from '../ui/IconButton';
import Note from '../ui/Note';
import { useAsk } from './FriendActions';

const ACCESS = [
  { value: false, label: 'Nur wir', qa: 'party-private' },
  { value: true, label: 'Mit anderen', qa: 'party-public' },
] as const;

type Member = Party['members'][number];
const ALONE: readonly Member[] = [{ id: 'you', name: 'Du', you: true, leader: true, asked: false }];

/** The six places of the table in the lobby (from the bottom middle, clockwise), in the order they are taken: you, then opposite. */
const SLOTS = stoolSlots(6);
const PLACES = [0, 3, 2, 4, 1, 5].map((i) => ({ ...SLOTS[i], side: SLOTS[i].y < 50 ? 'above' : 'below' }));
const at = ({ x, y }: { x: number; y: number }) => ({ '--x': x, '--y': y }) as CSSProperties;

/** The table of the club in small, and around it everybody who comes along, each on their own seat. */
function PartyTable({ party, busy, onDrop }: { party: Party | null; busy: boolean; onDrop: (m: Member) => void }) {
  const { friends } = useSocial();
  const { account } = useAccount();
  const own = useLoadout();
  const table = useTableArt(!party || party.leads ? own.tableSkin : undefined);
  const members = [...(party?.members ?? ALONE)].sort((a, b) => Number(b.you) - Number(a.you));
  const free = party?.duel ? [] : PLACES.slice(members.length);
  const rim = (m: Member) => {
    const league = friends.find((f) => f.name === m.name)?.league;
    return m.you ? stoolSrc(own.rim) : league ? stoolSrc(rimOf(league)) : undefined;
  };
  return (
    <div className="party-table">
      <img className="party-cloth" src={table.art.full} onError={table.onError} alt="" draggable={false} />
      <ul>
        {members.map((m, i) => (
          <li key={m.id} className={`party-seat is-${PLACES[i].side}${m.asked ? ' is-asked' : ''}`} style={at(PLACES[i])}>
            <Avatar name={m.you ? (account?.name ?? m.name) : m.name} rim={rim(m)} />
            <span className="party-who">
              <span className="party-name">{m.you ? 'Du' : m.name}</span>
              {m.asked && <span className="party-wait">Eingeladen</span>}
            </span>
            {party?.leads && !m.you && (
              <IconButton
                icon="close"
                size={16}
                hint="none"
                className="party-drop"
                label={m.asked ? `Einladung an ${m.name} zurückziehen` : `${m.name} aus der Party nehmen`}
                title={m.asked ? 'Einladung zurückziehen' : 'Aus der Party nehmen'}
                aria-disabled={busy}
                onClick={() => onDrop(m)}
              />
            )}
          </li>
        ))}
        {free.map((place) => (
          <li key={`${place.x} ${place.y}`} className="party-seat seat-empty" style={at(place)} aria-hidden="true" />
        ))}
      </ul>
    </div>
  );
}

/** Who comes along, and the way to a table together. */
export default function PartyPanel({ party, navigate }: { party: Party | null; navigate: Navigate }) {
  const [open, setOpen] = useState(false);
  const [opening, setOpening] = useState(false);
  const leader = party?.members.find((m) => m.leader);
  const { busy, problem, run } = useAsk(leader?.name ?? '');
  const waiting = party?.members.some((m) => m.asked) ?? false;
  const together = (party?.members.filter((m) => !m.asked).length ?? 0) > 1;

  const play = async () => {
    soundEngine.unlock();
    if (opening) return;
    setOpening(true);
    const code = await createTable({ ...DEFAULT_SETUP, isPublic: open });
    setOpening(false);
    if (social.get().party?.leads) goToParty(code, navigate);
  };

  const said = !party
    ? 'Lade Freunde ein, dann sitzt ihr zusammen an einem Tisch.'
    : party.duel
      ? waiting ? 'Euer Tisch steht bereit, sobald zugesagt ist.' : party.table ? 'Euer Tisch steht bereit.' : 'Euer Tisch wird erstellt.'
      : party.leads ? null : party.table ? `${leader?.name} sitzt schon am Tisch.` : `${leader?.name} sucht den Tisch aus. Du kommst von selbst mit.`;

  return (
    <section className={`party${party ? ' is-on' : ''}`} data-qa="party" aria-labelledby="party-title">
      <h2 className="ui-heading" id="party-title">
        {party?.duel ? 'Herausforderung' : 'Party'}
      </h2>
      <PartyTable party={party} busy={busy} onDrop={(m) => void run(() => social.dropMember(m.id))} />
      {said && <p className="ui-text is-soft">{said}</p>}
      {party?.leads && !party.duel && !party.table && <Choice options={ACCESS} value={open} onChange={setOpen} label="Wer darf dazu?" />}
      {problem && <Note>{problem}</Note>}
      {party && (
        <div className="party-actions">
          {party.table ? (
            <Button kind="main" size="l" wide data-qa="party-table" onClick={() => goToParty(party.table!, navigate)}>
              Zum Tisch
            </Button>
          ) : (
            party.leads && !party.duel && (
              <Button kind="main" size="l" wide data-qa="party-play" disabled={!together} loading={opening} onClick={() => void play()}>
                {opening ? 'Tisch wird erstellt' : 'Gemeinsam spielen'}
              </Button>
            )
          )}
          <Button kind="text" data-qa="party-leave" aria-disabled={busy} onClick={() => void run(() => social.leaveParty())}>
            {together ? 'Party verlassen' : 'Einladung zurückziehen'}
          </Button>
        </div>
      )}
    </section>
  );
}
