import { useState } from 'react';
import { STOOL_SRC } from '../../../shared/config/assets';
import { goToParty } from '../../hooks/useSocialLink';
import type { Navigate } from '../../hooks/useRoute';
import { soundEngine } from '../../audio/soundEngine';
import { social } from '../../social/socialStore';
import type { Party } from '../../../shared/social/types';
import HudIcon from '../hud/HudIcon';
import { createTable } from '../lobby/createTable';
import { ChoiceRail } from '../lobby/SetupRows';
import { DEFAULT_SETUP } from '../lobby/tableSetup';
import { useAsk } from './FriendActions';

const ACCESS = [
  { value: false, label: 'Nur wir', qa: 'party-private' },
  { value: true, label: 'Mit anderen', qa: 'party-public' },
] as const;

/** Who comes along, on the stools of the club, and the way to a table together. */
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

  return (
    <section className="party" data-qa="party" aria-labelledby="party-title">
      <h3 className="lc-pane-title" id="party-title">
        {party?.duel ? 'Herausforderung' : 'Party'}
      </h3>
      {!party && <p className="lc-pane-note">Lade Freunde ein, dann sitzt ihr zusammen an einem Tisch.</p>}
      {party && (
        <>
          <ul className="party-seats">
            {party.members.map((m) => (
              <li key={m.id} className={`party-seat${m.asked ? ' is-asked' : ''}`}>
                <span className="party-stool">
                  <img src={STOOL_SRC} alt="" draggable={false} />
                  <span className="party-name">{m.you ? 'Du' : m.name}</span>
                </span>
                {m.asked && <span className="party-wait">Eingeladen</span>}
                {party.leads && !m.you && (
                  <button type="button" className="party-drop" aria-label={m.asked ? `Einladung an ${m.name} zurückziehen` : `${m.name} aus der Party nehmen`} title={m.asked ? 'Einladung zurückziehen' : 'Aus der Party nehmen'} disabled={busy} onClick={() => void run(() => social.dropMember(m.id))}>
                    <HudIcon name="close" size={13} stroke={1.8} />
                  </button>
                )}
              </li>
            ))}
          </ul>
          {party.duel ? (
            <p className="lc-pane-note">{waiting ? 'Euer Tisch öffnet sich, sobald zugesagt ist.' : party.table ? 'Euer Tisch steht bereit.' : 'Euer Tisch wird geöffnet.'}</p>
          ) : !party.leads ? (
            <p className="lc-pane-note">{party.table ? `${leader?.name} sitzt schon am Tisch.` : `${leader?.name} sucht den Tisch aus. Du kommst von selbst mit.`}</p>
          ) : (
            !party.table && (
              <>
                <span id="party-access" className="lc-visually-hidden">
                  Wer darf dazu
                </span>
                <div className="lc-access">
                  <ChoiceRail options={ACCESS} value={open} onChange={setOpen} labelledBy="party-access" />
                </div>
              </>
            )
          )}
          {problem && <p className="lc-error" role="alert">{problem}</p>}
          <div className="party-actions">
            {party.table ? (
              <button type="button" className="lc-cta" data-qa="party-table" onClick={() => goToParty(party.table!, navigate)}>
                Zum Tisch
              </button>
            ) : (
              party.leads && !party.duel && (
                <button type="button" className="lc-cta" data-qa="party-play" disabled={!together || opening} aria-busy={opening} onClick={() => void play()}>
                  {opening ? 'Tisch wird geöffnet …' : 'Gemeinsam spielen'}
                </button>
              )
            )}
            <button type="button" className="friend-btn is-quiet is-chip" data-qa="party-leave" disabled={busy} onClick={() => void run(() => social.leaveParty())}>
              {together ? 'Party verlassen' : 'Einladung zurückziehen'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
