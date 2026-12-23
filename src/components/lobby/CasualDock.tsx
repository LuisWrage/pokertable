import { useEffect, useRef, useState } from 'react';
import { soundEngine } from '../../audio/soundEngine';
import { introRoundFor } from '../../croupier/introRound';
import { generateInviteKey, generateRoomCode, splitInviteCode } from '../../hooks/useRoute';
import { isUnknownTable, openOwnTable } from '../../room/ownTable';
import { saveCreateParams, type CreateParams } from '../../room/roomSession';
import { watchCasual } from '../../utils/publicCasual';
import { randomCode } from '../../utils/randomCode';
import { recordRecentRoom } from '../../utils/recentRooms';
import JoinByCode from './JoinByCode';
import { DEFAULT_CASUAL_PREVIEW, type CasualPreview } from './stageScene';
import TableReady from './TableReady';
import { activePassword, blindsLabel, DEFAULT_SETUP, type TableSetup } from './tableSetup';
import TableSetupForm from './TableSetupForm';

interface Props {
  navigate: (path: string) => void;
  active: boolean;
  /** Live blinds / stack / seats for the table above. */
  onPreview: (preview: CasualPreview) => void;
}

type Step = 'start' | 'create' | 'ready' | 'join';

/**
 * Casual, one task at a time: the start offers the ways to a table, then "Tisch erstellen", the finished table with
 * its link, or "Mit Code beitreten" each have the menu to themselves.
 */
export default function CasualDock({ navigate, active, onPreview }: Props) {
  const [step, setStep] = useState<Step>('start');
  // Kept here, so a half-configured table survives a step back or a look at the shop.
  const [setup, setSetup] = useState<TableSetup>(DEFAULT_SETUP);
  const [created, setCreated] = useState('');
  const [opening, setOpening] = useState(false);
  const [finding, setFinding] = useState(false);
  const [watchError, setWatchError] = useState('');
  /** The question to the server that would lead to a table. Whoever leaves the step or Casual takes it back. */
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, [active, step]);
  useEffect(() => { if (!active) setFinding(false); }, [active]);

  // The room shows the player's own table while it is being set up; otherwise the usual one.
  const { stake, stackBB, seats } = setup;
  const ownTable = step === 'create' || step === 'ready';
  useEffect(() => {
    if (active) onPreview(ownTable ? { smallBlind: stake.smallBlind, bigBlind: stake.bigBlind, stackBB, seats } : DEFAULT_CASUAL_PREVIEW);
  }, [active, ownTable, stake, stackBB, seats, onPreview]);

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
    const code = generateRoomCode();
    const inviteKey = setup.isPublic ? generateInviteKey() : undefined;
    const pw = activePassword(setup);
    const rules: CreateParams = {
      creator: randomCode(16),
      sb: stake.smallBlind,
      bb: stake.bigBlind,
      stack: stackBB * stake.bigBlind,
      timer: setup.timer,
      seats,
      visibility: setup.isPublic ? 'public' : 'private',
      ...(inviteKey ? { inviteKey } : {}),
      ...(pw ? { pw } : {}),
    };
    saveCreateParams(code, rules);
    setOpening(true);
    await openOwnTable(code, rules);
    setOpening(false);
    const inviteCode = inviteKey ? `${code}-${inviteKey}` : code;
    recordRecentRoom(inviteCode, `${blindsLabel(stake)} · ${seats} Plätze`);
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

  if (step === 'start') {
    return (
      <section className="lc-dock lc-dock--casual" data-qa="casual-lobby" aria-label="Casual">
        <div className="lc-paths">
          <div className="lc-pane">
            <h2 className="lc-pane-title">Eigener Tisch</h2>
            <p className="lc-pane-note">Privat mit Freunden oder offen für alle.</p>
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
            <h2 className="lc-pane-title">Öffentliche Runde</h2>
            <p className="lc-pane-note">Erst zuschauen, dann mit 100 BB einsteigen.</p>
            {watchError && <p className="lc-error" role="alert">{watchError}</p>}
            <button type="button" className="lc-cta" data-qa="casual-public" disabled={finding} onClick={() => void watch()}>
              {finding ? 'Tisch wird gesucht …' : 'Öffentlicher Runde beitreten'}
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="lc-dock lc-dock--casual lc-dock--step" data-qa="casual-lobby" data-step={step} aria-label="Casual">
      {step === 'create' && (
        <TableSetupForm
          setup={setup}
          opening={opening}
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
