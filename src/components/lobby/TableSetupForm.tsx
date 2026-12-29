import { useEffect, useRef, useState, type FormEvent } from 'react';
import { canEquip, catalogItem, TABLE_SKIN_IDS, type TableSkinId } from '../../../shared/cosmetics/loadout';
import { PLAN_AHEAD_MS } from '../../../shared/evening/types';
import { LEVEL_MINUTES, PRESET_LEVEL_MINUTES } from '../../../shared/tournament/rules';
import { fmtInt } from '../../../shared/utils/format';
import { toLocalInput, usualStart } from '../../evening/words';
import { feel } from '../../utils/feel';
import { MAX_PLAYER_NAME } from './lobbyState';
import { ChoiceRail, SetupRow, StepHead, withNumbers } from './SetupRows';
import { blindsLabel, foldedSummary, MAX_PASSWORD, SEAT_OPTIONS, STAKES, stepStack, TIMER_OPTIONS, tournamentOf, type TableSetup } from './tableSetup';

interface Props {
  setup: TableSetup;
  /** The table everybody will play on. */
  tableSkin: TableSkinId;
  /** The table is being opened on the server. */
  opening: boolean;
  /** Name on the invitation to a planned evening. `asksName`: there was none yet. */
  hostName: string;
  asksName: boolean;
  onHostName: (name: string) => void;
  /** Why the evening could not be planned. */
  problem: string;
  onChange: (patch: Partial<TableSetup>) => void;
  onBack: () => void;
  onCreate: () => void;
}

const number = (n: number) => ({ value: n, label: <span className="lc-num">{n}</span> });

/** "Heritage Grün" reads "Grün" here: the names of all tables share one line, the lobby table shows the chosen one. */
const shortSkinName = (id: TableSkinId) => catalogItem(id)?.nameDe.split(' ').at(-1);

/**
 * "Tisch erstellen": first who may join, then one line per setting. Everything is preset, so the button at the end
 * always works; the table above shows blinds, seats and stack while they change.
 */
export default function TableSetupForm({ setup, tableSkin, opening, hostName, asksName, onHostName, problem, onChange, onBack, onCreate }: Props) {
  const { stake, seats, stackBB, timer, password, isPublic, threeCards, fast, runTwice, start } = setup;
  const tournament = tournamentOf(setup);
  const [moreOpen, setMoreOpen] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  // On a short screen the opened options start below the visible rows.
  useEffect(() => {
    if (moreOpen) listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [moreOpen]);
  const skins = TABLE_SKIN_IDS.filter((id) => canEquip(id));
  const less = stepStack(stackBB, -1);
  const more = stepStack(stackBB, 1);

  const setStack = (to: number | null) => {
    if (to === null) return;
    feel('step');
    onChange({ stackBB: to });
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onCreate();
  };

  return (
    <form className="lc-setup" data-qa="table-setup" onSubmit={submit}>
      <div className="lc-setup-side">
        <StepHead title="Tisch erstellen" backLabel="Zurück zur Auswahl" onBack={onBack} />
        <span className="lc-visually-hidden" id="setup-access">
          Zugang
        </span>
        <ChoiceRail
          className="lc-access"
          labelledBy="setup-access"
          value={isPublic}
          onChange={(v) => onChange({ isPublic: v })}
          options={[
            { value: false, qa: 'access-private', label: <><span className="lc-access-name">Privat</span><span className="lc-access-note">Nur mit Link</span></> },
            { value: true, qa: 'access-public', label: <><span className="lc-access-name">Öffentlich</span><span className="lc-access-note">Offen für alle</span></> },
          ]}
        />
      </div>

      <div className="lc-setup-body">
        <div className="lc-set-list" ref={listRef}>
          {!isPublic && (
            <SetupRow label="Beginn" id="setup-start">
              <ChoiceRail
                labelledBy="setup-start"
                value={!!start}
                onChange={(later) => onChange({ start: later ? toLocalInput(usualStart(Date.now())) : '' })}
                options={[{ value: false, qa: 'start-now', label: 'Jetzt' }, { value: true, qa: 'start-later', label: 'Später' }]}
              />
            </SetupRow>
          )}
          {!isPublic && start && (
            <SetupRow label="Termin" id="setup-date-label" htmlFor="setup-date">
              <input className="lc-set-input" id="setup-date" type="datetime-local" required value={start} min={toLocalInput(Date.now())} max={toLocalInput(Date.now() + PLAN_AHEAD_MS)} onChange={(e) => onChange({ start: e.target.value || start })} />
            </SetupRow>
          )}
          {!isPublic && start && asksName && (
            <SetupRow label="Dein Name" id="setup-host-label" htmlFor="setup-host" note="für die Einladung">
              <input className="lc-set-input" id="setup-host" type="text" required autoComplete="nickname" maxLength={MAX_PLAYER_NAME} value={hostName} onChange={(e) => onHostName(e.target.value)} placeholder="Wie heißt du?" />
            </SetupRow>
          )}

          {!isPublic && (
            <SetupRow label="Spiel" id="setup-game">
              <ChoiceRail
                labelledBy="setup-game"
                value={!!tournament}
                onChange={(on) => onChange({ tournament: on ? PRESET_LEVEL_MINUTES : null })}
                options={[{ value: false, qa: 'game-cash', label: 'Offene Runde' }, { value: true, qa: 'game-tournament', label: 'Turnier' }]}
              />
            </SetupRow>
          )}

          {tournament ? (
            <SetupRow label="Blinds" id="setup-levels" note="steigen alle">
              <ChoiceRail
                labelledBy="setup-levels"
                value={tournament}
                onChange={(min) => onChange({ tournament: min })}
                options={LEVEL_MINUTES.map((min) => ({ value: min, qa: `level-${min}`, label: <span>{withNumbers(`${min} Minuten`)}</span> }))}
              />
            </SetupRow>
          ) : (
          <SetupRow label="Blinds" id="setup-blinds">
            <ChoiceRail
              labelledBy="setup-blinds"
              value={stake.id}
              onChange={(id) => onChange({ stake: STAKES.find((s) => s.id === id) ?? stake })}
              options={STAKES.map((s) => ({ value: s.id, label: <span className="lc-num">{blindsLabel(s)}</span> }))}
            />
          </SetupRow>
          )}

          <SetupRow label="Plätze" id="setup-seats">
            <ChoiceRail labelledBy="setup-seats" value={seats} onChange={(n) => onChange({ seats: n })} options={SEAT_OPTIONS.map(number)} />
          </SetupRow>

          {!tournament && (
          <SetupRow label="Startstack" id="setup-stack" note={withNumbers(`${fmtInt(stackBB)} Big Blinds`)}>
            <div className="lc-stepper" role="group" aria-labelledby="setup-stack">
              <button type="button" className="lc-stepper-btn" data-qa="stack-less" aria-label="Weniger Chips" disabled={less === null} onClick={() => setStack(less)}>
                −
              </button>
              <output className="lc-qty lc-stepper-value" aria-live="polite">
                <span className="lc-num" data-qa="stack-value">{fmtInt(stackBB * stake.bigBlind)}</span>
                <span className="lc-qty-unit">Chips</span>
              </output>
              <button type="button" className="lc-stepper-btn" data-qa="stack-more" aria-label="Mehr Chips" disabled={more === null} onClick={() => setStack(more)}>
                +
              </button>
            </div>
          </SetupRow>
          )}

          {skins.length > 1 && (
            <SetupRow label="Tisch" id="setup-skin">
              <ChoiceRail
                labelledBy="setup-skin"
                value={tableSkin}
                onChange={(id) => onChange({ tableSkin: id })}
                options={skins.map((id) => ({ value: id, qa: `skin-${id}`, label: shortSkinName(id) }))}
              />
            </SetupRow>
          )}

          {isPublic && (
            <SetupRow label="Drei Karten" id="setup-three" note="Dealer wählt">
              <ChoiceRail
                labelledBy="setup-three"
                value={threeCards}
                onChange={(on) => onChange({ threeCards: on })}
                options={[{ value: false, qa: 'three-off', label: 'Aus' }, { value: true, qa: 'three-on', label: 'An' }]}
              />
            </SetupRow>
          )}

          <button type="button" className={`lc-set lc-set--fold${moreOpen ? ' is-open' : ''}`} data-qa="setup-more" aria-expanded={moreOpen} aria-controls="setup-more" onClick={() => setMoreOpen((v) => !v)}>
            <span className="lc-set-name">Weitere Optionen</span>
            <span className="lc-set-summary">{!moreOpen && withNumbers(foldedSummary(setup))}</span>
            <span className="kyoto-ui-icon kyoto-ui-icon--chevron-down" aria-hidden="true" />
          </button>

          <div id="setup-more" hidden={!moreOpen}>
            <SetupRow label="Bedenkzeit" id="setup-timer" note="in Sekunden">
              <ChoiceRail labelledBy="setup-timer" value={timer} onChange={(n) => onChange({ timer: n })} options={TIMER_OPTIONS.map(number)} />
            </SetupRow>
            {!isPublic && (
              <SetupRow label="Pausen" id="setup-pace">
                <ChoiceRail
                  labelledBy="setup-pace"
                  value={fast}
                  onChange={(on) => onChange({ fast: on })}
                  options={[{ value: false, qa: 'pace-normal', label: 'Normal' }, { value: true, qa: 'pace-fast', label: 'Kurz' }]}
                />
              </SetupRow>
            )}
            {!isPublic && !tournament && (
              <SetupRow label="Bei All-In" id="setup-twice">
                <ChoiceRail
                  labelledBy="setup-twice"
                  value={runTwice}
                  onChange={(on) => onChange({ runTwice: on })}
                  options={[{ value: false, qa: 'twice-off', label: 'Einmal' }, { value: true, qa: 'twice-on', label: 'Auch zweimal' }]}
                />
              </SetupRow>
            )}
            {!isPublic && (
              <SetupRow label="Passwort" id="setup-pw-label" htmlFor="setup-pw">
                <input
                  className="lc-set-input"
                  id="setup-pw"
                  type="text"
                  autoComplete="off"
                  maxLength={MAX_PASSWORD}
                  value={password}
                  onChange={(e) => onChange({ password: e.target.value })}
                  placeholder="Ohne Passwort"
                />
              </SetupRow>
            )}
          </div>
        </div>

        <div className="lc-setup-actions">
          {problem && <p className="lc-error" role="alert">{problem}</p>}
          <button type="submit" className="lc-cta" data-qa="casual-create" disabled={opening}>
            {start && !isPublic ? (opening ? 'Wird geplant …' : 'Abend planen') : opening ? 'Wird eröffnet …' : 'Tisch eröffnen'}
          </button>
        </div>
      </div>
    </form>
  );
}
