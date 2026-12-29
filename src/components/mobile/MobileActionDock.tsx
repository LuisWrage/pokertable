import { useEffect, useMemo, useRef, useState } from 'react';
import type { PublicSeatState, PublicTableState } from '../../../shared/types/protocol';
import { useBetDraft } from '../../hooks/useBetDraft';
import { getCoarseSliderStep, stepBetAmount } from '../../utils/betRounding';
import { feel } from '../../utils/feel';
import { fmtAmount } from '../../../shared/utils/format';
import { buildPresets, clamp, computeActionOptions, isHandLive } from '../common/game';
import KyotoPrecisionSlider from '../hud/KyotoPrecisionSlider';
import MoreTime from '../hud/MoreTime';
import QuickSizes from '../hud/QuickSizes';

interface Props {
  state: PublicTableState;
  me: PublicSeatState;
  showBB: boolean;
  /** Only while the time reserve is offered. */
  onMoreTime?: () => void;
}

/**
 * One-thumb console at the bottom edge (portrait phone). Hero's turn: exactly three wide buttons (Fold red,
 * Check / Call blue, Bet / Raise orange). The first tap on Bet / Raise opens the amount drawer above the buttons
 * (quick sizes, - slider +, amount); the dock zone grows by the drawer's full height, so the table is laid out in
 * the space that is left and nothing is covered. The orange button then shows the live amount and stays where it
 * is; a second tap sends it. Not the hero's turn: one slim pre-action row (Check / Fold, Auto-Check).
 *
 * The amount, the open drawer and the pre-action live in the shared action session (useBetDraft): turning the
 * phone hands exactly the same draft to the landscape column.
 */
export default function MobileActionDock({ state, me, showBB, onMoreTime }: Props) {
  const draft = useBetDraft();
  const opts = useMemo(() => computeActionOptions(state, me), [state, me]);
  const live = isHandLive(state);
  const inHand = live && (me.status === 'active' || me.status === 'allin') && me.hasCards;
  const bb = state.config.bigBlind;
  const fmt = (v: number) => fmtAmount(v, bb, showBB);
  const pre = draft?.pre ?? null;
  const raiseOpen = draft?.raiseOpen ?? false;
  const maxTo = Math.max(opts.minTo, opts.maxTo);
  const step = getCoarseSliderStep(bb);
  // Short screens (CSS: max-height 760px) show one compact amount row; "Schnellwahl" swaps the quick sizes into
  // that same row. Tall screens show both rows and ignore this flag.
  const [presetsOpen, setPresetsOpen] = useState(false);
  useEffect(() => setPresetsOpen(false), [state.handId, state.actionSeq]);
  const raiseBtn = useRef<HTMLButtonElement>(null);

  const presets = useMemo(() => (opts.canRaise ? buildPresets(state, opts) : []), [state, opts]);

  if (!inHand || !draft) return null;

  if (!opts.isMyTurn) {
    if (me.status === 'allin') {
      return (
        <div className="m-dock m-dock--pre" role="status">
          <p className="m-dock-whisper">All-In. Karten werden aufgedeckt.</p>
        </div>
      );
    }
    // Nobody is on the clock any more (the last call closed the hand): nothing is left to choose in advance.
    if (state.activeSeatIndex === null) return null;
    return (
      <div className="m-dock m-dock--pre" role="group" aria-label="Vorab-Aktionen">
        {(['checkfold', 'autocheck'] as const).map((p) => (
          <button
            key={p}
            type="button"
            className={`m-pre ${pre === p ? 'is-on' : ''}`}
            data-pre={p}
            aria-pressed={pre === p}
            onClick={() => {
              feel('step');
              draft.setPre(pre === p ? null : p);
            }}
          >
            <span className="m-pre-led" aria-hidden />
            {p === 'checkfold' ? 'Check / Fold' : 'Auto-Check'}
          </button>
        ))}
      </div>
    );
  }

  const total = clamp(Math.round(draft.raiseTotal), opts.minTo, maxTo);
  const view = draft.raiseView;
  const aggressiveLabel = opts.aggressiveKind === 'bet' ? 'Bet' : 'Raise';
  const callWord = opts.canCheck ? 'Check' : opts.callIsAllIn ? 'All-In' : 'Call';
  const callAmt = opts.canCheck ? '' : fmt(opts.callAmount);
  const tap = (fn: () => unknown, kind: 'action' | 'confirm' = 'action') => () => {
    if (!draft.tapAllowed(kind)) return;
    fn();
  };

  const onRaise = () => {
    if (!opts.canRaise) return;
    if (!raiseOpen) {
      // Opening never sends: the confirm tap is held back for a moment (double tap, layout shift).
      feel('step');
      draft.setRaiseOpen(true);
      return;
    }
    draft.confirmRaise();
  };
  const closeRaise = () => {
    draft.setRaiseOpen(false);
    draft.clear();
    raiseBtn.current?.focus({ preventScroll: true });
  };
  const nudge = (dir: 1 | -1) => {
    feel('step');
    draft.setTotal(stepBetAmount(total, dir, opts.minTo, maxTo, step, false));
  };

  return (
    <div
      className={`m-dock m-dock--turn ${raiseOpen ? 'is-raising' : ''} ${presetsOpen ? 'has-presets' : ''}`}
      role="group"
      aria-label="Aktionen"
      data-qa="action-dock"
    >
      {onMoreTime && <MoreTime onMoreTime={onMoreTime} />}
      {raiseOpen && opts.canRaise && (
        <div className="m-raise" data-qa="raise-drawer">
          <div className="m-raise-presets" role="group" aria-label="Schnellwahl" data-qa="raise-presets">
            <QuickSizes
              presets={presets}
              value={total}
              fmt={fmt}
              buttonClass="m-preset"
              onPick={(v) => {
                draft.setTotal(v);
                setPresetsOpen(false);
              }}
            />
            <button type="button" className="m-preset m-raise-less" aria-label="Schnellwahl schließen" data-qa="raise-less" onClick={() => setPresetsOpen(false)}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
          <div className="m-raise-row">
            <button type="button" className="m-step" aria-label="Weniger" onClick={() => nudge(-1)} disabled={total <= opts.minTo}>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
                <path d="M6 12h12" />
              </svg>
            </button>
            <div className="m-slider">
              <KyotoPrecisionSlider
                min={opts.minTo}
                max={maxTo}
                value={total}
                step={step}
                onChange={(v) => draft.setTotal(v)}
                valueText={(v) => `${aggressiveLabel} ${fmt(v)}`}
                label="Betrag"
              />
            </div>
            <button type="button" className="m-step" aria-label="Mehr" onClick={() => nudge(1)} disabled={total >= maxTo}>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
                <path d="M6 12h12M12 6v12" />
              </svg>
            </button>
            <span className="m-raise-amount tabular-nums" data-qa="raise-amount">{fmt(total)}</span>
            <button
              type="button"
              className="m-raise-more"
              aria-expanded={presetsOpen}
              data-qa="raise-more"
              onClick={() => setPresetsOpen(true)}
            >
              Schnellwahl
            </button>
            <button type="button" className="m-raise-close" aria-label="Betrag schließen" data-qa="raise-close" onClick={closeRaise}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
        </div>
      )}
      <div className="m-actions">
        <button type="button" className="m-btn m-btn--fold" data-action="fold" onClick={tap(draft.fold)}>
          Fold
        </button>
        <button
          type="button"
          className="m-btn m-btn--call"
          data-action={opts.canCheck ? 'check' : opts.callIsAllIn ? 'allin' : 'call'}
          onClick={tap(draft.checkCall)}
        >
          {callWord}
          {callAmt && <span className="m-btn-amt tabular-nums">{callAmt}</span>}
        </button>
        {opts.canRaise && (
          <button
            ref={raiseBtn}
            type="button"
            className={`m-btn m-btn--raise ${raiseOpen ? 'is-armed' : ''} ${raiseOpen && view.short ? 'is-short' : ''}`}
            data-action={raiseOpen ? view.action : 'open-raise'}
            aria-expanded={raiseOpen}
            onClick={tap(onRaise, raiseOpen ? 'confirm' : 'action')}
          >
            {raiseOpen ? view.word : aggressiveLabel}
            {raiseOpen && <span className="m-btn-amt tabular-nums" data-qa="raise-button-amount">{view.short ? `min ${fmt(opts.minTo)}` : fmt(view.total)}</span>}
          </button>
        )}
      </div>
    </div>
  );
}
