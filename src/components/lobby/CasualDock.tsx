import { useEffect, useRef, useState } from 'react';
import { soundEngine } from '../../audio/soundEngine';
import { useLoadout } from '../../cosmetics/loadoutStore';
import { introRoundFor } from '../../croupier/introRound';
import type { PlannedEvening } from '../../../shared/evening/types';
import { splitInviteCode } from '../../../shared/utils/tableCodes';
import { isUnknownTable } from '../../room/ownTable';
import { planEvening } from '../../evening/planned';
import { eveningPath } from '../../hooks/useRoute';
import { useSocial } from '../../social/socialStore';
import { companionsOf, listNames } from '../../social/socialWords';
import { watchCasual } from '../../room/watchCasual';
import { recordRecentRoom } from '../../utils/recentRooms';
import { createTable } from './createTable';
import Button from '../ui/Button';
import Note from '../ui/Note';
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

/**
 * Casual, one task at a time: the start offers the ways to a table, then "Tisch erstellen", the finished table with
 * its link, or "Mit Code beitreten" each have the menu to themselves.
 */
export default function CasualDock({ navigate, active, name, onName, onPreview, today }: Props) {
  const [step, setStep] = useState<Step>('start');
  /** Whoever comes back to the start is on the button they left by. */
  const startRef = useRef<HTMLElement>(null);
  const leftBy = useRef<'create' | 'join' | null>(null);
  const open = (next: 'create' | 'join') => {
    leftBy.current = next;
    setStep(next);
  };
  useEffect(() => {
    if (step === 'start' && leftBy.current) startRef.current?.querySelector<HTMLElement>(`[data-qa="casual-${leftBy.current}-open"]`)?.focus({ preventScroll: true });
  }, [step]);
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
      if (!controller.signal.aborted) setWatchError(e instanceof Error ? e.message : 'Wir finden gerade keinen Tisch.');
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
      if (answer.kind === 'ok') return navigate(eveningPath((answer.body as PlannedEvening).id));
      return setPlanError(answer.kind === 'refused' && answer.code === 'FULL' ? 'Du hast schon zehn Abende geplant. Sag erst einen davon ab.' : 'Der Abend ist noch nicht geplant: Der Server antwortet nicht. Versuch es gleich noch einmal.');
    }
    setOpening(false);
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

  // Whoever leads a party takes it along, to a table of their own as well as into a public round.
  const { party } = useSocial();
  const companions = party?.leads ? companionsOf(party) : [];
  const along = companions.length > 0 ? `${listNames(companions)} ${companions.length === 1 ? 'kommt' : 'kommen'} mit, sobald du sitzt.` : null;

  if (step === 'start') {
    return (
      <section key="start" ref={startRef} className="lc-dock lc-dock--casual lc-dock--start" data-qa="casual-lobby" aria-label="Casual">
        <h1 className="kyoto-sr-only">Casual</h1>
        {active && <TodayList {...today} navigate={navigate} />}
        <div className="lc-own">
          <h2 className="ui-heading">Eigener Tisch</h2>
          <p className="ui-text is-soft">Privat mit Freunden oder offen für alle.</p>
          <div className="ui-actions">
            <Button data-qa="casual-create-open" disabled={finding} onClick={() => open('create')}>
              Tisch erstellen
            </Button>
            <Button data-qa="casual-join-open" disabled={finding} onClick={() => open('join')}>
              Mit Code beitreten
            </Button>
          </div>
        </div>
        <div className="lc-public">
          {watchError ? (
            <Note>{watchError} Versuch es gleich noch einmal oder erstelle einen eigenen Tisch.</Note>
          ) : along ? (
            <Note tone="good" icon="friends">{along}</Note>
          ) : (
            <p className="ui-text is-soft">Schau erst zu und steig ein, wann du willst.</p>
          )}
          <Button kind="main" size="l" wide data-qa="casual-public" loading={finding} onClick={() => void watch()}>
            {finding ? 'Tisch wird gesucht' : 'Öffentlicher Runde beitreten'}
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section key={step} className="lc-dock lc-dock--casual lc-dock--step" data-qa="casual-lobby" data-step={step} aria-label="Casual">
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
    </section>
  );
}
