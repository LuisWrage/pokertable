import { useEffect, useRef, useState, type FormEvent } from 'react';
import { canEquip, catalogItem, TABLE_SKIN_IDS, type TableSkinId } from '../../../shared/cosmetics/loadout';
import { fmtInt } from '../../../shared/utils/format';
import { ChoiceRail, SetupRow, StepHead, withNumbers } from './SetupRows';
import { blindsLabel, foldedSummary, MAX_PASSWORD, SEAT_OPTIONS, STAKES, stepStack, TIMER_OPTIONS, type TableSetup } from './tableSetup';

interface Props {
  setup: TableSetup;
  /** The table everybody will play on. */
  tableSkin: TableSkinId;
  /** The table is being opened on the server. */
  opening: boolean;
  onChange: (patch: Partial<TableSetup>) => void;
  onBack: () => void;
  onCreate: () => void;
}

const number = (n: number) => ({ value: n, label: <span className="lc-num">{n}</span> });

/**
 * "Tisch erstellen": first who may join, then one line per setting. Everything is preset, so the button at the end
 * always works; the table above shows blinds, seats and stack while they change.
 */
export default function TableSetupForm({ setup, tableSkin, opening, onChange, onBack, onCreate }: Props) {
  const { stake, seats, stackBB, timer, password, isPublic, threeCards, fast } = setup;
  const [moreOpen, setMoreOpen] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  // On a short screen the opened options start below the visible rows.
  useEffect(() => {
    if (moreOpen) listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [moreOpen]);
  const skins = TABLE_SKIN_IDS.filter((id) => canEquip(id));
  const less = stepStack(stackBB, -1);
  const more = stepStack(stackBB, 1);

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
          <SetupRow label="Blinds" id="setup-blinds">
            <ChoiceRail
              labelledBy="setup-blinds"
              value={stake.id}
              onChange={(id) => onChange({ stake: STAKES.find((s) => s.id === id) ?? stake })}
              options={STAKES.map((s) => ({ value: s.id, label: <span className="lc-num">{blindsLabel(s)}</span> }))}
            />
          </SetupRow>

          <SetupRow label="Plätze" id="setup-seats">
            <ChoiceRail labelledBy="setup-seats" value={seats} onChange={(n) => onChange({ seats: n })} options={SEAT_OPTIONS.map(number)} />
          </SetupRow>

          <SetupRow label="Startstack" id="setup-stack" note={withNumbers(`${fmtInt(stackBB)} Big Blinds`)}>
            <div className="lc-stepper" role="group" aria-labelledby="setup-stack">
              <button type="button" className="lc-stepper-btn" data-qa="stack-less" aria-label="Weniger Chips" disabled={less === null} onClick={() => less !== null && onChange({ stackBB: less })}>
                −
              </button>
              <output className="lc-qty lc-stepper-value" aria-live="polite">
                <span className="lc-num" data-qa="stack-value">{fmtInt(stackBB * stake.bigBlind)}</span>
                <span className="lc-qty-unit">Chips</span>
              </output>
              <button type="button" className="lc-stepper-btn" data-qa="stack-more" aria-label="Mehr Chips" disabled={more === null} onClick={() => more !== null && onChange({ stackBB: more })}>
                +
              </button>
            </div>
          </SetupRow>

          {skins.length > 1 && (
            <SetupRow label="Tisch" id="setup-skin" note="für alle">
              <ChoiceRail
                labelledBy="setup-skin"
                value={tableSkin}
                onChange={(id) => onChange({ tableSkin: id })}
                options={skins.map((id) => ({ value: id, qa: `skin-${id}`, label: catalogItem(id)?.nameDe }))}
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
            <SetupRow label="Zug-Timer" id="setup-timer" note="in Sekunden">
              <ChoiceRail labelledBy="setup-timer" value={timer} onChange={(n) => onChange({ timer: n })} options={TIMER_OPTIONS.map(number)} />
            </SetupRow>
            {!isPublic && (
              <SetupRow label="Tempo" id="setup-pace" note="der Pausen">
                <ChoiceRail
                  labelledBy="setup-pace"
                  value={fast}
                  onChange={(on) => onChange({ fast: on })}
                  options={[{ value: false, qa: 'pace-normal', label: 'Normal' }, { value: true, qa: 'pace-fast', label: 'Schneller' }]}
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
          <button type="submit" className="lc-cta" data-qa="casual-create" disabled={opening}>
            {opening ? 'Wird eröffnet …' : 'Tisch eröffnen'}
          </button>
        </div>
      </div>
    </form>
  );
}
