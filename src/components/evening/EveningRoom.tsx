import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { DOORS_MS, PLAN_AHEAD_MS, type PlannedEvening } from '../../../shared/evening/types';
import { useAccount } from '../../account/accountStore';
import { answerEvening, callOffEvening, moveEvening } from '../../evening/planned';
import { plannedTable } from '../../evening/plannedTable';
import { comingText, toLocalInput, whenText } from '../../evening/words';
import { eveningUrl, type Navigate } from '../../hooks/useRoute';
import { PUSH_HINT, usePush, wantPush } from '../../push/pushStore';
import { NAME_KEY } from '../../room/roomSession';
import { deviceStore } from '../../utils/browserStorage';
import type { ServerAnswer } from '../../utils/ownServer';
import { shareLink } from '../../utils/shareLink';
import HudIcon from '../hud/HudIcon';
import { MAX_PLAYER_NAME } from '../lobby/lobbyState';
import ReplayTable from '../replay/ReplayTable';

interface Props {
  evening: PlannedEvening;
  onChange: (evening: PlannedEvening) => void;
  navigate: Navigate;
}

const FAILED = 'Das hat gerade nicht geklappt. Versuch es gleich noch einmal.';

/** The table of a planned evening: whoever says yes takes a stool. */
export default function EveningRoom({ evening: e, onChange, navigate }: Props) {
  const { account, status } = useAccount();
  const [name, setName] = useState(() => deviceStore.getItem(NAME_KEY) ?? '');
  /** Asked for a name only when there was none. */
  const [asksName] = useState(!name.trim());
  const [step, setStep] = useState<'answer' | 'move' | 'call-off'>('answer');
  const [start, setStart] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const push = usePush();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(tick);
  }, []);

  const own = account?.name ?? name.trim();
  // The server has the last word about the name: it may have shortened it.
  const you = e.answer ? e.coming.find((n) => n === own) ?? (e.mine ? e.coming[0] : own) : null;
  const table = useMemo(() => plannedTable(e, you), [e, you]);
  const [day, clock] = whenText(e.startMs, now).split(/, (?=\d\d:)/);
  const open = now >= e.startMs - DOORS_MS;

  const run = async (asking: Promise<ServerAnswer>, done?: string) => {
    setBusy(true);
    const answer = await asking;
    setBusy(false);
    if (answer.kind !== 'ok') return setNote(answer.kind === 'refused' && answer.code === 'FULL' ? 'Es haben schon zu viele zugesagt.' : FAILED);
    setNote(done ?? null);
    setStep('answer');
    onChange(answer.body as PlannedEvening);
  };
  const say = (coming: boolean) => {
    if (!account) deviceStore.setItem(NAME_KEY, own);
    void run(answerEvening(e.id, coming, own));
  };
  const share = async () => {
    const done = await shareLink({ title: `Pokerabend: ${whenText(e.startMs, Date.now())}`, url: eveningUrl(e.id) });
    if (done === 'copied') setNote('Link kopiert. Schick ihn deinen Freunden.');
    if (done === 'refused') setNote(eveningUrl(e.id));
  };
  const remindMe = async () => {
    if (push.way !== 'open') return setNote(PUSH_HINT[push.way]);
    if (!(await wantPush({ evenings: true }))) setNote(PUSH_HINT.blocked);
  };

  const line = (text: ReactNode) => <p className="replay-sentence" role="status">{note ?? text}</p>;
  let dock: ReactNode;
  if (e.cancelled) {
    dock = (
      <>
        {line('Dieser Pokerabend ist abgesagt.')}
        <div className="replay-choices"><button type="button" className="kd-btn is-primary" onClick={() => navigate('/')}>Zur Lobby</button></div>
      </>
    );
  } else if (step === 'call-off') {
    dock = (
      <>
        {line('Den Abend absagen? Alle, die zugesagt haben, sehen es hier.')}
        <div className="replay-choices">
          <button type="button" className="kd-btn is-secondary" onClick={() => setStep('answer')}>Behalten</button>
          <button type="button" className="kd-btn is-alarm" data-qa="evening-call-off-confirm" disabled={busy} onClick={() => void run(callOffEvening(e.id))}>Absagen</button>
        </div>
      </>
    );
  } else if (step === 'move') {
    const submit = (event: FormEvent) => {
      event.preventDefault();
      void run(moveEvening(e.id, new Date(start).getTime()), 'Der neue Termin steht.');
    };
    dock = (
      <form className="evening-move" onSubmit={submit}>
        {note && line(note)}
        <label className="evening-field">
          <span>Neuer Termin</span>
          <input type="datetime-local" required autoFocus value={start} min={toLocalInput(now)} max={toLocalInput(now + PLAN_AHEAD_MS)} onChange={(event) => setStart(event.target.value)} />
        </label>
        <div className="replay-choices">
          <button type="button" className="kd-btn is-secondary" onClick={() => setStep('answer')}>Zurück</button>
          <button type="submit" className="kd-btn is-primary" data-qa="evening-move-save" disabled={busy}>Verschieben</button>
        </div>
      </form>
    );
  } else if (!e.answer) {
    dock = (
      <>
        {line(e.answer === false ? (e.mine ? 'Du bist nicht dabei. Der Tisch bleibt für die anderen offen.' : 'Schade, du hast abgesagt.') : `${e.host} lädt dich zum Pokerabend ein.`)}
        {asksName && !account && status !== 'loading' && (
          <label className="evening-field">
            <span>Dein Name</span>
            <input type="text" autoComplete="nickname" autoCapitalize="words" enterKeyHint="done" maxLength={MAX_PLAYER_NAME} value={name} data-qa="evening-name" onChange={(event) => setName(event.target.value)} />
          </label>
        )}
        <div className="replay-choices">
          {e.answer === null && <button type="button" className="kd-btn is-secondary" data-qa="evening-no" disabled={busy || !own} onClick={() => say(false)}>Kann nicht</button>}
          <button type="button" className="kd-btn is-primary" data-qa="evening-yes" disabled={busy || !own} onClick={() => say(true)}>{e.answer === false ? 'Doch dabei' : 'Ich bin dabei'}</button>
        </div>
      </>
    );
  } else {
    dock = (
      <>
        {line(comingText(e, you))}
        <div className="replay-choices">
          {open ? (
            <>
              <button type="button" className="kd-btn is-secondary" onClick={() => void share()}>Link teilen</button>
              <button type="button" className="kd-btn is-primary" data-qa="evening-table" onClick={() => navigate(`/room/${e.code}`)}>Zum Tisch</button>
            </>
          ) : (
            <>
              <a className="kd-btn is-secondary" data-qa="evening-calendar" href={`${__APP_SERVER__ ?? ''}/api/evenings/${e.id}/abend.ics`}>In den Kalender</a>
              <button type="button" className="kd-btn is-primary" data-qa="evening-share" onClick={() => void share()}>Freunde einladen</button>
            </>
          )}
        </div>
        <div className="evening-more">
          {!open && (push.wants.evenings
            ? <span>Du wirst kurz vorher erinnert.</span>
            : (push.way === 'open' || PUSH_HINT[push.way]) && <button type="button" data-qa="evening-remind" onClick={() => void remindMe()}>Erinnere mich</button>)}
          <button type="button" data-qa="evening-out" disabled={busy} onClick={() => say(false)}>Ich kann doch nicht</button>
        </div>
      </>
    );
  }

  return (
    <ReplayTable
      state={table}
      seat={you ? 0 : null}
      onInvite={e.cancelled ? undefined : () => void share()}
      overlay={
        <div className={`evening-date${e.cancelled ? ' is-off' : ''}`} data-qa="evening-date">
          <span>{day}</span>
          <strong>{clock}</strong>
        </div>
      }
      corner={
        <>
          {e.mine && !e.cancelled && (
            <>
              <button type="button" className="m-icon" aria-label="Termin verschieben" data-qa="evening-move" onClick={() => { setStart(toLocalInput(e.startMs)); setNote(null); setStep('move'); }}>
                <HudIcon name="clock" />
              </button>
              <button type="button" className="m-icon" aria-label="Abend absagen" data-qa="evening-call-off" onClick={() => { setNote(null); setStep('call-off'); }}>
                <HudIcon name="trash" />
              </button>
            </>
          )}
          <button type="button" className="m-icon" aria-label="Zur Lobby" onClick={() => navigate('/')}>
            <HudIcon name="close" />
          </button>
        </>
      }
      dock={<div className="replay-dock evening-dock" data-qa="evening-dock">{dock}</div>}
    />
  );
}
