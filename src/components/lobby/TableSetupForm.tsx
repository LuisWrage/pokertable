import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { canEquip, catalogItem, TABLE_SKIN_IDS, type TableSkinId } from '../../../shared/cosmetics/loadout';
import { PLAN_AHEAD_MS } from '../../../shared/evening/types';
import { LEVEL_MINUTES, PRESET_LEVEL_MINUTES } from '../../../shared/tournament/rules';
import { fmtInt } from '../../../shared/utils/format';
import { toLocalInput, usualStart } from '../../evening/words';
import Button from '../ui/Button';
import Choice from '../ui/Choice';
import DateField from '../ui/DateField';
import Field from '../ui/Field';
import Icon from '../ui/Icon';
import Note from '../ui/Note';
import Qty from './Qty';
import { MAX_PLAYER_NAME } from './lobbyState';
import { SetupRow, StepHead, useRowGlide, useWholeLines } from './SetupRows';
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

const number = (n: number) => ({ value: n, label: n });

/** A sample of the cloth above its name. "Heritage Grün" reads "Grün" here: the names of all tables share one line. */
const skinLabel = (id: TableSkinId) => (
  <span className="lc-cloth">
    <span className={`lc-cloth-sample is-${id}`} />
    {catalogItem(id)?.nameDe.split(' ').at(-1)}
  </span>
);

/**
 * "Tisch erstellen": first who may join, then one line per setting. Everything is preset, so the button at the end
 * always works; the table beside it shows cloth, blinds, seats and stack while they change.
 */
export default function TableSetupForm({ setup, tableSkin, opening, hostName, asksName, onHostName, problem, onChange, onBack, onCreate }: Props) {
  const { stake, seats, stackBB, timer, password, isPublic, threeCards, fast, runTwice, start } = setup;
  const tournament = tournamentOf(setup);
  const [moreOpen, setMoreOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useWholeLines(listRef);
  // The opened options start below the visible rows.
  useLayoutEffect(() => {
    if (moreOpen) listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [moreOpen]);
  useRowGlide(formRef);
  const skins = TABLE_SKIN_IDS.filter((id) => canEquip(id));
  const less = stepStack(stackBB, -1);
  const more = stepStack(stackBB, 1);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onCreate();
  };

  const planned = !isPublic && !!start;

  return (
    <form className="lc-step" data-qa="table-setup" ref={formRef} onSubmit={submit}>
      <StepHead title="Tisch erstellen" backLabel="Zurück zur Auswahl" onBack={onBack} />
      <SetupRow label="Zugang" id="setup-access" note={isPublic ? 'offen für alle' : 'nur mit Link'}>
        <Choice
          labelledBy="setup-access"
          value={isPublic}
          onChange={(v) => onChange({ isPublic: v })}
          options={[{ value: false, qa: 'access-private', label: 'Privat' }, { value: true, qa: 'access-public', label: 'Öffentlich' }]}
        />
      </SetupRow>
      <div className="lc-set-list" ref={listRef}>
        {!isPublic && (
          <SetupRow label="Beginn" id="setup-start">
            <Choice
              labelledBy="setup-start"
              value={!!start}
              onChange={(later) => onChange({ start: later ? toLocalInput(usualStart(Date.now())) : '' })}
              options={[{ value: false, qa: 'start-now', label: 'Jetzt' }, { value: true, qa: 'start-later', label: 'Später' }]}
            />
          </SetupRow>
        )}
        {planned && (
          <SetupRow label="Termin" id="setup-date-label">
            <DateField label="Termin" labelHidden id="setup-date" required value={start} min={toLocalInput(Date.now())} max={toLocalInput(Date.now() + PLAN_AHEAD_MS)} onChange={(value) => onChange({ start: value || start })} />
          </SetupRow>
        )}
        {planned && asksName && (
          <SetupRow label="Dein Name" id="setup-host-label" note="für die Einladung">
            <Field label="Dein Name" labelHidden id="setup-host" required autoComplete="nickname" maxLength={MAX_PLAYER_NAME} value={hostName} onChange={onHostName} placeholder="Wie heißt du?" />
          </SetupRow>
        )}

        {!isPublic && (
          <SetupRow label="Spiel" id="setup-game">
            <Choice
              labelledBy="setup-game"
              value={!!tournament}
              onChange={(on) => onChange({ tournament: on ? PRESET_LEVEL_MINUTES : null })}
              options={[{ value: false, qa: 'game-cash', label: 'Lockere Runde' }, { value: true, qa: 'game-tournament', label: 'Turnier' }]}
            />
          </SetupRow>
        )}

        {tournament ? (
          <SetupRow label="Blinds" id="setup-levels" note="steigen alle">
            <Choice
              labelledBy="setup-levels"
              value={tournament}
              onChange={(min) => onChange({ tournament: min })}
              options={LEVEL_MINUTES.map((min) => ({ value: min, qa: `level-${min}`, label: `${min} Minuten` }))}
            />
          </SetupRow>
        ) : (
          <SetupRow label="Blinds" id="setup-blinds" note="Pflichteinsätze">
            <Choice
              labelledBy="setup-blinds"
              value={stake.id}
              onChange={(id) => onChange({ stake: STAKES.find((s) => s.id === id) ?? stake })}
              options={STAKES.map((s) => ({ value: s.id, label: blindsLabel(s) }))}
            />
          </SetupRow>
        )}

        <SetupRow label="Plätze" id="setup-seats">
          <Choice labelledBy="setup-seats" value={seats} onChange={(n) => onChange({ seats: n })} options={SEAT_OPTIONS.map(number)} />
        </SetupRow>

        {!tournament && (
          <SetupRow label="Startstack" id="setup-stack" note={`${fmtInt(stackBB)} Big Blinds`}>
            <div className="lc-stepper" role="group" aria-labelledby="setup-stack">
              <Button aria-label="Weniger Chips" data-qa="stack-less" disabled={less === null} onClick={() => less !== null && onChange({ stackBB: less })}>
                <Icon name="minus" />
              </Button>
              <output aria-live="polite">
                <Qty value={fmtInt(stackBB * stake.bigBlind)} unit="Chips" qa="stack-value" />
              </output>
              <Button aria-label="Mehr Chips" data-qa="stack-more" disabled={more === null} onClick={() => more !== null && onChange({ stackBB: more })}>
                <Icon name="plus" />
              </Button>
            </div>
          </SetupRow>
        )}

        {skins.length > 1 && (
          <SetupRow label="Tisch" id="setup-skin" note="sehen alle">
            <Choice
              labelledBy="setup-skin"
              value={tableSkin}
              onChange={(id) => onChange({ tableSkin: id })}
              options={skins.map((id) => ({ value: id, qa: `skin-${id}`, label: skinLabel(id) }))}
            />
          </SetupRow>
        )}

        {isPublic && (
          <SetupRow label="Drei Karten" id="setup-three" note="Dealer wählt">
            <Choice
              labelledBy="setup-three"
              value={threeCards}
              onChange={(on) => onChange({ threeCards: on })}
              options={[{ value: false, qa: 'three-off', label: 'Aus' }, { value: true, qa: 'three-on', label: 'An' }]}
            />
          </SetupRow>
        )}

        <button type="button" className="lc-fold" data-qa="setup-more" aria-expanded={moreOpen} aria-controls="setup-more" onClick={() => setMoreOpen((v) => !v)}>
          <span className="lc-fold-name">Weitere Optionen</span>
          <span className="lc-set-summary">{!moreOpen && foldedSummary(setup)}</span>
          <Icon name="chevron-down" />
        </button>

        <div className="lc-set-more" id="setup-more" hidden={!moreOpen}>
          <SetupRow label="Bedenkzeit" id="setup-timer" note="in Sekunden">
            <Choice labelledBy="setup-timer" value={timer} onChange={(n) => onChange({ timer: n })} options={TIMER_OPTIONS.map(number)} />
          </SetupRow>
          {!isPublic && (
            <SetupRow label="Pausen" id="setup-pace" note="nach der Hand">
              <Choice
                labelledBy="setup-pace"
                value={fast}
                onChange={(on) => onChange({ fast: on })}
                options={[{ value: false, qa: 'pace-normal', label: 'Normal' }, { value: true, qa: 'pace-fast', label: 'Kurz' }]}
              />
            </SetupRow>
          )}
          {!isPublic && !tournament && (
            <SetupRow label="Bei All-In" id="setup-twice" note="Board austeilen">
              <Choice
                labelledBy="setup-twice"
                value={runTwice}
                onChange={(on) => onChange({ runTwice: on })}
                options={[{ value: false, qa: 'twice-off', label: 'Einmal' }, { value: true, qa: 'twice-on', label: 'Auch zweimal' }]}
              />
            </SetupRow>
          )}
          {!isPublic && (
            <SetupRow label="Passwort" id="setup-pw-label">
              <Field label="Passwort" labelHidden id="setup-pw" maxLength={MAX_PASSWORD} value={password} onChange={(value) => onChange({ password: value })} placeholder="Ohne Passwort" />
            </SetupRow>
          )}
        </div>
      </div>

      <div className="lc-step-foot">
        {problem && <Note>{problem}</Note>}
        <Button kind="main" size="l" wide type="submit" data-qa="casual-create" loading={opening}>
          {planned ? (opening ? 'Wird geplant' : 'Abend planen') : opening ? 'Wird erstellt' : 'Tisch erstellen'}
        </Button>
      </div>
    </form>
  );
}
