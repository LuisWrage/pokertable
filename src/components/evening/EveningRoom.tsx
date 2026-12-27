import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AnimatePresence } from 'framer-motion';
import { DOORS_MS, PLAN_AHEAD_MS, type PlannedEvening } from '../../../shared/evening/types';
import { fmtInt } from '../../../shared/utils/format';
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
import { MAX_PLAYER_NAME } from '../lobby/lobbyState';
import ClubGate from '../replay/ClubGate';
import ReplayTable from '../replay/ReplayTable';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import EmptyState from '../ui/EmptyState';
import DateField from '../ui/DateField';
import Field from '../ui/Field';
import IconButton from '../ui/IconButton';
import type { Tone } from '../ui/Note';
import Toast from '../ui/Toast';

interface Props {
  evening: PlannedEvening;
  onChange: (evening: PlannedEvening) => void;
  navigate: Navigate;
}

const AGAIN = 'Prüfe deine Verbindung und versuch es noch einmal.';
const MAIN = '.replay-choices > .is-main';
const MOVE = '[data-qa="evening-move"]';
/** A hint that explains a way through the settings of a phone takes longer to read. */
const HINT_MS = 12_000;

/** How the evening stands for whoever looks at it. Who comes sits at the table above. */
const Says = ({ line, children }: { line: string; children?: ReactNode }) => (
  <div className="evening-says" role="status">
    <p className="evening-line">{line}</p>
    {children && <p className="evening-note">{children}</p>}
  </div>
);

/** The table of a planned evening: whoever says yes takes a stool. */
export default function EveningRoom({ evening: e, onChange, navigate }: Props) {
  const { account, status } = useAccount();
  const [name, setName] = useState(() => deviceStore.getItem(NAME_KEY) ?? '');
  /** Asked for a name only when there was none. */
  const [asksName] = useState(!name.trim());
  const nameField = useRef<HTMLInputElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  /** Where the keyboard goes on when the button it pressed has left with its step. */
  const next = useRef<string | null>(null);
  useEffect(() => {
    if (!next.current) return;
    dockRef.current?.querySelector<HTMLElement>(next.current)?.focus({ preventScroll: true });
    next.current = null;
  });
  const [nameless, setNameless] = useState<string | null>(null);
  /** Said yes on this page: the own disc lands on its stool. */
  const [sat, setSat] = useState(false);
  const [step, setStep] = useState<'answer' | 'move' | 'call-off'>('answer');
  const [start, setStart] = useState('');
  /** Which button is waiting for the server. */
  const [busy, setBusy] = useState<'yes' | 'no' | 'move' | 'call-off' | null>(null);
  const [note, setNote] = useState<{ text: string; tone: Tone; ms?: number } | null>(null);
  /** The browser neither shares nor copies: the link itself is shown, to be taken by hand. */
  const [byHand, setByHand] = useState(false);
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
  const title = e.mine ? 'Dein Pokerabend' : e.answer === null ? `${e.host} lädt dich ein` : e.answer ? 'Du bist dabei' : `Pokerabend mit ${e.host}`;

  const toAnswer = (focus: string | null) => {
    next.current = focus;
    setStep('answer');
  };
  const run = async (what: NonNullable<typeof busy>, asking: Promise<ServerAnswer>, failed: string, done?: string) => {
    setBusy(what);
    const answer = await asking;
    setBusy(null);
    toAnswer(what === 'move' ? MOVE : answer.kind === 'ok' && what !== 'call-off' ? MAIN : null);
    if (answer.kind !== 'ok') return setNote({ text: answer.kind === 'refused' && answer.code === 'FULL' ? `Die Gästeliste ist voll. Frag am besten ${e.host}.` : `${failed} ${AGAIN}`, tone: 'bad' });
    setNote(done ? { text: done, tone: 'good' } : null);
    onChange(answer.body as PlannedEvening);
  };
  const say = (coming: boolean) => {
    if (!own) {
      setNameless(coming ? `Schreib deinen Namen dazu, dann steht er auf dem Hocker.` : `Schreib deinen Namen dazu, dann weiß ${e.host} Bescheid.`);
      return nameField.current?.focus();
    }
    if (coming) setSat(true);
    if (!account) deviceStore.setItem(NAME_KEY, own);
    void run(coming ? 'yes' : 'no', answerEvening(e.id, coming, own), 'Deine Antwort kam nicht an.');
  };
  const share = async () => {
    const done = await shareLink({ title: `Pokerabend: ${whenText(e.startMs, Date.now())}`, url: eveningUrl(e.id) });
    if (done === 'copied') setNote({ text: 'Link kopiert. Schick ihn deinen Freunden.', tone: 'good' });
    setByHand(done === 'refused');
  };
  const hint = (text: string | null) => text && setNote({ text, tone: 'info', ms: HINT_MS });
  const remindMe = async () => {
    if (push.way !== 'open') return hint(PUSH_HINT[push.way]);
    if (!(await wantPush({ evenings: true }))) hint(PUSH_HINT.blocked);
  };

  if (e.cancelled) {
    return (
      <ClubGate onHome={() => navigate('/')} qa="evening-dock">
        <EmptyState
          size="page"
          mark="seat"
          title="Dieser Pokerabend ist abgesagt"
          action={
            <div className="ui-actions">
              <Button kind="main" size="l" onClick={() => navigate('/')}>
                Zur Lobby
              </Button>
            </div>
          }
        >
          {e.mine ? 'Alle, die zugesagt haben, sehen es unter demselben Link.' : `${e.host} hatte für ${whenText(e.startMs, now).replace(' Uhr', '\u00a0Uhr')} eingeladen. In der Lobby findest du andere Tische.`}
        </EmptyState>
      </ClubGate>
    );
  }

  const ownWays = e.mine && (
    <>
      <Button kind="text" data-qa="evening-move" onClick={() => { setStart(toLocalInput(e.startMs)); setNote(null); setStep('move'); }}>Verschieben</Button>
      <Button kind="text" data-qa="evening-call-off" onClick={() => { setNote(null); setStep('call-off'); }}>Abend absagen</Button>
    </>
  );
  let dock: ReactNode;
  if (step === 'move') {
    const submit = (event: FormEvent) => {
      event.preventDefault();
      void run('move', moveEvening(e.id, new Date(start).getTime()), 'Der Termin ließ sich nicht verschieben.', 'Der neue Termin steht.');
    };
    dock = (
      <form className="evening-move" onSubmit={submit}>
        <DateField label="Neuer Termin" required autoFocus value={start} min={toLocalInput(now)} max={toLocalInput(now + PLAN_AHEAD_MS)} onChange={(value) => setStart(value || start)} />
        <div className="replay-choices">
          <Button kind="quiet" size="l" onClick={() => toAnswer(MOVE)}>Zurück</Button>
          <Button kind="main" size="l" type="submit" data-qa="evening-move-save" loading={busy === 'move'}>Verschieben</Button>
        </div>
      </form>
    );
  } else if (!e.answer) {
    const asked = e.answer === null;
    dock = (
      <>
        <Says line={asked ? comingText(e, you) : e.mine ? 'Du bist nicht dabei.' : 'Schade, du hast abgesagt.'}>
          {!asked && (e.mine ? 'Der Tisch bleibt für die anderen offen.' : comingText(e, you))}
        </Says>
        {asksName && !account && status !== 'loading' && (
          <Field
            ref={nameField}
            label="Dein Name"
            type="text"
            autoComplete="nickname"
            placeholder="z. B. Toni"
            hint="So sehen dich die anderen am Tisch."
            error={nameless}
            maxLength={MAX_PLAYER_NAME}
            value={name}
            data-qa="evening-name"
            onChange={(next) => {
              setName(next);
              setNameless(null);
            }}
          />
        )}
        <div className="replay-choices">
          {asked && <Button kind="quiet" size="l" data-qa="evening-no" disabled={busy === 'yes'} loading={busy === 'no'} onClick={() => say(false)}>Kann nicht</Button>}
          <Button kind="main" size="l" data-qa="evening-yes" disabled={busy === 'no'} loading={busy === 'yes'} onClick={() => say(true)}>{asked ? 'Ich komme' : 'Ich komme doch'}</Button>
        </div>
        {ownWays && <div className="evening-more">{ownWays}</div>}
        {asked && !account && <p className="evening-what">Texas Hold’em im Browser, mit Spielchips und ohne Anmeldung</p>}
      </>
    );
  } else {
    dock = (
      <>
        <Says line={comingText(e, you)}>{!open && push.wants.evenings && 'Du wirst kurz vorher erinnert.'}</Says>
        {byHand && <Field label="Link zum Abend" readOnly value={eveningUrl(e.id)} onChange={() => undefined} onFocus={(event) => event.currentTarget.select()} />}
        <div className="replay-choices">
          {open ? (
            <>
              <Button size="l" onClick={() => void share()}>Link teilen</Button>
              <Button kind="main" size="l" data-qa="evening-table" onClick={() => navigate(`/room/${e.code}`)}>Zum Tisch</Button>
            </>
          ) : (
            <>
              <Button size="l" data-qa="evening-calendar" href={`${__APP_SERVER__ ?? ''}/api/evenings/${e.id}/abend.ics`} aria-label="In den Kalender eintragen">Kalender</Button>
              <Button kind="main" size="l" data-qa="evening-share" onClick={() => void share()}>Freunde einladen</Button>
            </>
          )}
        </div>
        <div className="evening-more">
          {!open && !push.wants.evenings && (push.way === 'open' || PUSH_HINT[push.way]) && (
            <Button kind="text" data-qa="evening-remind" onClick={() => void remindMe()}>Erinnere mich</Button>
          )}
          <Button kind="text" data-qa="evening-out" loading={busy === 'no'} onClick={() => say(false)}>Ich kann doch nicht</Button>
          {ownWays}
        </div>
      </>
    );
  }

  return (
    <ReplayTable
      state={table}
      seat={null}
      laid
      onHome={() => navigate('/')}
      onInvite={() => void share()}
      overlay={
        <div className={`evening-cloth${sat && you ? ' has-sat' : ''}`} data-qa="evening-date">
          <h1 className="evening-host" key={title}>{title}</h1>
          <p className="evening-day">{day}</p>
          <p className="evening-clock num">{clock}</p>
          <p className="evening-blinds num">Blinds {fmtInt(e.sb)}/{fmtInt(e.bb)}</p>
        </div>
      }
      corner={<IconButton icon="close" label="Zur Lobby" hint="left" onClick={() => navigate('/')} />}
      dock={<div ref={dockRef} className={`replay-dock evening-dock${asksName && !account ? ' asks-name' : e.mine ? ' is-host' : ''}`} data-qa="evening-dock">{dock}</div>}
    >
      <div className="hud-top-center ui-toasts" aria-live="polite">
        <AnimatePresence>
          {note && <Toast key={note.text} tone={note.tone} ms={note.ms} onGone={() => setNote(null)}>{note.text}</Toast>}
        </AnimatePresence>
      </div>
      <Dialog
        open={step === 'call-off'}
        onClose={() => setStep('answer')}
        title="Diesen Abend absagen?"
        actions={
          <>
            <Button kind="main" onClick={() => setStep('answer')}>
              Abend behalten
            </Button>
            <Button kind="danger" data-qa="evening-call-off-confirm" loading={busy === 'call-off'} onClick={() => void run('call-off', callOffEvening(e.id), 'Die Absage kam nicht an.')}>
              Absagen
            </Button>
          </>
        }
      >
        <p>Alle, die zugesagt haben, sehen es unter demselben Link.</p>
      </Dialog>
    </ReplayTable>
  );
}
