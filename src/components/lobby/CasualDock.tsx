import { Component, createRef, useEffect, useRef, useState, type ReactNode } from 'react';
import { soundEngine } from '../../audio/soundEngine';
import { DUR, EASE_GLIDE } from '../../config/motion';
import { useLoadout } from '../../cosmetics/loadoutStore';
import { introRoundFor } from '../../croupier/introRound';
import { prefersReducedMotion } from '../../hooks/useReducedMotion';
import type { PlannedEvening } from '../../../shared/evening/types';
import { splitInviteCode } from '../../../shared/utils/tableCodes';
import { isUnknownTable } from '../../room/ownTable';
import { planEvening } from '../../evening/planned';
import { eveningPath } from '../../hooks/useRoute';
import { useSocial } from '../../social/socialStore';
import { companionsOf, listNames } from '../../social/socialWords';
import { watchCasual } from '../../room/watchCasual';
import { feel } from '../../utils/feel';
import { recordRecentRoom } from '../../utils/recentRooms';
import { createTable } from './createTable';
import JoinByCode from './JoinByCode';
import { DEFAULT_CASUAL_PREVIEW, type CasualPreview } from './stageScene';
import TableReady from './TableReady';
import { DEFAULT_SETUP, plannedStart, startOf, tableSkinFor, type TableSetup } from './tableSetup';
import TableSetupForm from './TableSetupForm';
import TodayList, { type TodayProps } from './TodayList';

interface Props {
  navigate: (path: string) => void;
  active: boolean;
  /** The player's name, empty before the first one. */
  name: string;
  onName: (name: string) => void;
  /** Live blinds / stack / seats for the table above. */
  onPreview: (preview: CasualPreview) => void;
  today: Omit<TodayProps, 'navigate'>;
}

type Step = 'start' | 'create' | 'ready' | 'join';

/** How far into the menu a step lies: the way back plays the way there backwards. */
const DEPTH: Record<Step, number> = { start: 0, create: 1, join: 1, ready: 2 };
/** Where the menu is a tray at the foot of the screen (lobbyMenu.css). */
const TRAY = '(max-width: 767px) and (orientation: portrait)';
const EASING = `cubic-bezier(${EASE_GLIDE.join(', ')})`;

interface Leaving {
  from: Step;
  /** A still copy of the step that goes: nothing in it can be pressed, focused, read or found. */
  ghost: HTMLElement;
  /** How far its settings were scrolled; a copy starts at the top. */
  scrolled: number;
  opacity: string;
  /** Upper edge of the tray as it stands, also in the middle of a glide. */
  top: number;
}

/**
 * One step gives way to the next: the old one fades out as a copy while the new one comes in, never both readable, and
 * the tray glides from its old upper edge to the new one without its height being animated. A class, because the copy
 * has to be taken before React removes the old step.
 */
class StepStage extends Component<{ step: Step; children: ReactNode }> {
  private content = createRef<HTMLDivElement>();
  private glide: Animation | null = null;

  getSnapshotBeforeUpdate(before: { step: Step }): Leaving | null {
    const content = this.content.current;
    if (before.step === this.props.step || !content) return null;
    const ghost = content.cloneNode(true) as HTMLElement;
    for (const node of [ghost, ...ghost.querySelectorAll('[id], [data-qa]')]) {
      node.removeAttribute('id');
      node.removeAttribute('data-qa');
    }
    ghost.classList.add('lc-step-ghost');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.setAttribute('inert', '');
    // It keeps its height, although the menu around it may get another one.
    ghost.style.height = `${content.offsetHeight}px`;
    const tray = content.closest('.lc-dock-wrap');
    return {
      from: before.step,
      ghost,
      scrolled: content.querySelector('.lc-set-list')?.scrollTop ?? 0,
      opacity: getComputedStyle(content).opacity,
      top: tray?.getBoundingClientRect().top ?? 0,
    };
  }

  componentDidUpdate(_props: unknown, _state: unknown, leaving?: Leaving | null) {
    const content = this.content.current;
    const stage = content?.parentElement;
    if (!leaving || !content || !stage) return;
    const still = prefersReducedMotion();
    const way = still ? 0 : DEPTH[this.props.step] < DEPTH[leaving.from] ? -8 : 8;
    const leaveMs = (still ? DUR.still : DUR.leave) * 1000;

    stage.querySelectorAll(':scope > .lc-step-ghost').forEach((old) => old.remove());
    stage.append(leaving.ghost);
    const list = leaving.ghost.querySelector('.lc-set-list');
    if (list) list.scrollTop = leaving.scrolled;
    // A copy would start its stylesheet movements from the beginning.
    leaving.ghost.getAnimations({ subtree: true }).forEach((own) => own.cancel());
    const gone = leaving.ghost.animate(
      [{ opacity: leaving.opacity, transform: 'translateY(0)' }, { opacity: 0, transform: `translateY(${-way}px)` }],
      { duration: leaveMs, easing: EASING, fill: 'forwards' },
    );
    gone.onfinish = () => leaving.ghost.remove();
    // The new one waits until the old one is faint.
    content.animate(
      [{ opacity: 0, transform: `translateY(${way}px)` }, { opacity: 1, transform: 'translateY(0)' }],
      { duration: (still ? DUR.still : DUR.slow) * 1000, delay: leaveMs / 2, easing: EASING, fill: 'backwards' },
    );

    const tray = content.closest('.lc-dock-wrap');
    if (!tray) return;
    this.glide?.cancel();
    if (still || !window.matchMedia(TRAY).matches) return;
    const from = leaving.top - tray.getBoundingClientRect().top;
    if (from) this.glide = tray.animate([{ transform: `translateY(${from}px)` }, { transform: 'translateY(0)' }], { duration: DUR.sheet * 1000, easing: EASING });
  }

  render() {
    return (
      <div className="lc-steps">
        <div className="lc-step" key={this.props.step} ref={this.content}>
          {this.props.children}
        </div>
      </div>
    );
  }
}

/**
 * Casual, one task at a time: the start offers the ways to a table, then "Tisch erstellen", the finished table with
 * its link, or "Mit Code beitreten" each have the menu to themselves.
 */
export default function CasualDock({ navigate, active, name, onName, onPreview, today }: Props) {
  const [step, setStep] = useState<Step>('start');
  // Kept here, so a half-configured table survives a step back or a look at the shop.
  const [setup, setSetup] = useState<TableSetup>(DEFAULT_SETUP);
  const [created, setCreated] = useState('');
  const [opening, setOpening] = useState(false);
  const [typedName, setTypedName] = useState('');
  const [planError, setPlanError] = useState('');
  const asksName = !name.trim();
  const hostName = asksName ? typedName : name;
  const [finding, setFinding] = useState(false);
  const [watchError, setWatchError] = useState('');
  /** The question to the server that would lead to a table. Whoever leaves the step or Casual takes it back. */
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, [active, step]);
  useEffect(() => { if (!active) setFinding(false); }, [active]);

  // The room shows the player's own table while it is being set up; otherwise the usual one.
  const { seats } = setup;
  const { stake, stackBB } = startOf(setup);
  const tableSkin = tableSkinFor(setup, useLoadout().tableSkin);
  const ownTable = step === 'create' || step === 'ready';
  useEffect(() => {
    if (active) onPreview(ownTable ? { smallBlind: stake.smallBlind, bigBlind: stake.bigBlind, stackBB, seats, tableSkin } : DEFAULT_CASUAL_PREVIEW);
  }, [active, ownTable, stake, stackBB, seats, tableSkin, onPreview]);

  async function watch() {
    if (pending.current) return;
    soundEngine.unlock();
    const controller = new AbortController();
    pending.current = controller;
    setFinding(true);
    setWatchError('');
    try {
      const code = introRoundFor('casual') ?? (await watchCasual(undefined, controller.signal));
      if (!controller.signal.aborted) navigate('/room/' + code);
    } catch (e) {
      if (!controller.signal.aborted) setWatchError(e instanceof Error ? e.message : 'Bitte erneut versuchen.');
    } finally {
      if (pending.current === controller) { pending.current = null; setFinding(false); }
    }
  }

  const create = async () => {
    soundEngine.unlock();
    if (opening) return;
    setOpening(true);
    setPlanError('');
    const startMs = plannedStart(setup);
    const inviteCode = await createTable(setup, startMs !== null);
    if (startMs !== null) {
      if (asksName) onName(hostName);
      const answer = await planEvening({ code: inviteCode, startMs, seats, sb: stake.smallBlind, bb: stake.bigBlind, stack: stackBB * stake.bigBlind, name: hostName });
      setOpening(false);
      feel(answer.kind === 'ok' ? 'done' : 'no');
      if (answer.kind === 'ok') return navigate(eveningPath((answer.body as PlannedEvening).id));
      return setPlanError(answer.kind === 'refused' && answer.code === 'FULL' ? 'Du hast schon zehn Abende geplant.' : 'Das hat gerade nicht geklappt. Versuch es gleich noch einmal.');
    }
    setOpening(false);
    feel('done');
    setCreated(inviteCode);
    // Whoever went back in the meantime stays there: the table waits under "Mit Code beitreten".
    setStep((now) => (now === 'create' ? 'ready' : now));
  };

  /** Goes to the table. False when nobody opened one with this code. */
  const join = async (code: string): Promise<boolean> => {
    soundEngine.unlock();
    const controller = new AbortController();
    pending.current = controller;
    const unknown = await isUnknownTable(splitInviteCode(code).roomCode, controller.signal);
    if (controller.signal.aborted) return true;
    pending.current = null;
    if (unknown) return false;
    recordRecentRoom(code);
    navigate(`/room/${code}`);
    return true;
  };

  // Whoever leads a party takes it along, to a table of their own as well as into a public round: said once.
  const { party } = useSocial();
  const companions = party?.leads ? companionsOf(party) : [];
  const along = companions.length > 0 ? `${listNames(companions)} ${companions.length === 1 ? 'kommt' : 'kommen'} mit, sobald du sitzt.` : null;

  return (
    <section
      className={`lc-dock lc-dock--casual${step === 'start' ? '' : ' lc-dock--step'}`}
      data-qa="casual-lobby"
      data-step={step === 'start' ? undefined : step}
      aria-label="Casual"
    >
      <StepStage step={step}>
        {step === 'start' && (
          <div className="lc-paths">
            {active && <TodayList {...today} navigate={navigate} />}
            <div className="lc-pane">
              <h2 className="lc-pane-title">Eigener Tisch</h2>
              <div className="lc-paths-pair">
                <button type="button" className="lc-ghost" data-qa="casual-create-open" disabled={finding} onClick={() => setStep('create')}>
                  Tisch erstellen
                </button>
                <button type="button" className="lc-ghost" data-qa="casual-join-open" disabled={finding} onClick={() => setStep('join')}>
                  Mit Code beitreten
                </button>
              </div>
            </div>
            <div className="lc-pane">
              <p className="lc-pane-note">{along ?? 'Du schaust erst zu und steigst ein, wann du willst.'}</p>
              {watchError && <p className="lc-error" role="alert">{watchError}</p>}
              <button type="button" className="lc-cta" data-qa="casual-public" disabled={finding} aria-busy={finding} onClick={() => void watch()}>
                {finding ? 'Tisch wird gesucht …' : 'Öffentlicher Runde beitreten'}
              </button>
            </div>
          </div>
        )}
        {step === 'create' && (
          <TableSetupForm
            setup={setup}
            tableSkin={tableSkin}
            opening={opening}
            hostName={hostName}
            asksName={asksName}
            onHostName={setTypedName}
            problem={planError}
            onChange={(patch) => setSetup((s) => ({ ...s, ...patch }))}
            onBack={() => setStep('start')}
            onCreate={() => void create()}
          />
        )}
        {step === 'ready' && <TableReady code={created} setup={setup} onBack={() => setStep('create')} onEnter={() => navigate(`/room/${created}`)} />}
        {step === 'join' && <JoinByCode onBack={() => setStep('start')} onJoin={join} />}
      </StepStage>
    </section>
  );
}
