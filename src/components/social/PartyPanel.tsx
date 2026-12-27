import { useState } from 'react';
import { goToParty } from '../../hooks/useSocialLink';
import type { Navigate } from '../../hooks/useRoute';
import { soundEngine } from '../../audio/soundEngine';
import { social } from '../../social/socialStore';
import type { Party } from '../../../shared/social/types';
import { createTable } from '../lobby/createTable';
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

/** The six chairs of a table: you sit below in the middle, whoever comes next opposite. */
const CHAIRS = ['below-1', 'above-1', 'above-0', 'above-2', 'below-0', 'below-2'] as const;
const ALONE: Party['members'] = [{ id: 'you', name: 'Du', you: true, leader: true, asked: false }];

/** Who comes along, around a table of the club, and the way to a real one together. */
export default function PartyPanel({ party, navigate }: { party: Party | null; navigate: Navigate }) {
  const [open, setOpen] = useState(false);
  const [opening, setOpening] = useState(false);
  const leader = party?.members.find((m) => m.leader);
  const { busy, problem, run } = useAsk(leader?.name ?? '');
  const waiting = party?.members.some((m) => m.asked) ?? false;
  const together = (party?.members.filter((m) => !m.asked).length ?? 0) > 1;
  const members = [...(party?.members ?? ALONE)].sort((a, b) => Number(b.you) - Number(a.you));
  const free = party?.duel ? [] : CHAIRS.slice(members.length);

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
      ? waiting ? 'Euer Tisch öffnet sich, sobald zugesagt ist.' : party.table ? 'Euer Tisch steht bereit.' : 'Euer Tisch wird geöffnet.'
      : party.leads ? null : party.table ? `${leader?.name} sitzt schon am Tisch.` : `${leader?.name} sucht den Tisch aus. Du kommst von selbst mit.`;

  return (
    <section className={`party${party ? ' is-on' : ''}`} data-qa="party" aria-labelledby="party-title">
      <h3 className="ui-heading" id="party-title">
        {party?.duel ? 'Herausforderung' : 'Party'}
      </h3>
      <ul className="party-table">
        {members.map((m, i) => (
          <li key={m.id} className={`party-seat is-${CHAIRS[i]}${m.asked ? ' is-asked' : ''}`}>
            <span className="party-chair">
              <Avatar name={m.you ? 'Du' : m.name} />
              {party?.leads && !m.you && (
                <IconButton
                  icon="close"
                  size={16}
                  hint="none"
                  className="party-drop"
                  label={m.asked ? `Einladung an ${m.name} zurückziehen` : `${m.name} aus der Party nehmen`}
                  title={m.asked ? 'Einladung zurückziehen' : 'Aus der Party nehmen'}
                  disabled={busy}
                  onClick={() => void run(() => social.dropMember(m.id))}
                />
              )}
            </span>
            <span className="party-who">
              <span className="party-name">{m.you ? 'Du' : m.name}</span>
              {m.asked && <span className="party-wait">Eingeladen</span>}
            </span>
          </li>
        ))}
        {free.map((chair) => (
          <li key={chair} className={`party-seat is-${chair}`} aria-hidden="true">
            <span className="party-chair seat-empty" />
          </li>
        ))}
      </ul>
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
                {opening ? 'Tisch wird geöffnet …' : 'Gemeinsam spielen'}
              </Button>
            )
          )}
          <Button kind="text" data-qa="party-leave" disabled={busy} onClick={() => void run(() => social.leaveParty())}>
            {together ? 'Party verlassen' : 'Einladung zurückziehen'}
          </Button>
        </div>
      )}
    </section>
  );
}
