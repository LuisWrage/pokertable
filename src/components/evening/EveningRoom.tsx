import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { AnimatePresence } from 'framer-motion';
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
import RoomGate from '../hud/RoomGate';
import { MAX_PLAYER_NAME } from '../lobby/lobbyState';
import ReplayTable from '../replay/ReplayTable';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import EmptyState from '../ui/EmptyState';
import Field from '../ui/Field';
import IconButton from '../ui/IconButton';
import type { Tone } from '../ui/Note';
import Toast from '../ui/Toast';
import Coming from './Coming';

interface Props {
  evening: PlannedEvening;
  onChange: (evening: PlannedEvening) => void;
  navigate: Navigate;
}

const AGAIN = 'Prüfe deine Verbindung und versuch es noch einmal.';
/** A hint that explains a way through the settings of a phone takes longer to read. */
const HINT_MS = 12_000;

/** The table of a planned evening: whoever says yes takes a stool. */
export default function EveningRoom({ evening: e, onChange, navigate }: Props) {
  const { account, status } = useAccount();
  const [name, setName] = useState(() => deviceStore.getItem(NAME_KEY) ?? '');
  /** Asked for a name only when there was none. */
  const [asksName] = useState(!name.trim());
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

  const run = async (what: NonNullable<typeof busy>, asking: Promise<ServerAnswer>, failed: string, done?: string) => {
    setBusy(what);
    const answer = await asking;
    setBusy(null);
    setStep('answer');
    if (answer.kind !== 'ok') return setNote({ text: answer.kind === 'refused' && answer.code === 'FULL' ? `Die Gästeliste ist voll. Frag am besten ${e.host}.` : `${failed} ${AGAIN}`, tone: 'bad' });
    setNote(done ? { text: done, tone: 'good' } : null);
    onChange(answer.body as PlannedEvening);
  };
  const say = (coming: boolean) => {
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
      <RoomGate>
        <div className="table-gate" data-qa="evening-dock">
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
            {e.mine ? 'Alle, die zugesagt haben, sehen es unter demselben Link.' : `${e.host} hatte für ${whenText(e.startMs, now)} eingeladen. In der Lobby findest du andere Tische.`}
          </EmptyState>
        </div>
      </RoomGate>
    );
  }

  let dock: ReactNode;
  if (step === 'move') {
    const submit = (event: FormEvent) => {
      event.preventDefault();
      void run('move', moveEvening(e.id, new Date(start).getTime()), 'Der Termin ließ sich nicht verschieben.', 'Der neue Termin steht.');
    };
    dock = (
      <form className="evening-move" onSubmit={submit}>
        <Field label="Neuer Termin" type="datetime-local" required autoFocus value={start} min={toLocalInput(now)} max={toLocalInput(now + PLAN_AHEAD_MS)} onChange={setStart} />
        <div className="replay-choices">
          <Button kind="quiet" size="l" onClick={() => setStep('answer')}>Zurück</Button>
          <Button kind="main" size="l" type="submit" data-qa="evening-move-save" loading={busy === 'move'}>Verschieben</Button>
        </div>
      </form>
    );
  } else if (!e.answer) {
    const asked = e.answer === null;
    dock = (
      <>
        <Coming coming={e.coming} title={asked ? `${e.host} lädt dich zum Pokerabend ein.` : e.mine ? 'Du bist nicht dabei.' : 'Schade, du hast abgesagt.'}>
          {!asked && e.mine ? 'Der Tisch bleibt für die anderen offen.' : comingText(e, you)}
        </Coming>
        {asksName && !account && status !== 'loading' && (
          <Field label="Dein Name" type="text" autoComplete="nickname" maxLength={MAX_PLAYER_NAME} value={name} data-qa="evening-name" onChange={setName} />
        )}
        <div className="replay-choices">
          {asked && <Button kind="quiet" size="l" data-qa="evening-no" disabled={busy === 'yes' || !own} loading={busy === 'no'} onClick={() => say(false)}>Kann nicht</Button>}
          <Button kind="main" size="l" data-qa="evening-yes" disabled={busy === 'no' || !own} loading={busy === 'yes'} onClick={() => say(true)}>{asked ? 'Ich komme' : 'Ich komme doch'}</Button>
        </div>
      </>
    );
  } else {
    dock = (
      <>
        <Coming coming={e.coming} title={comingText(e, you)}>{!open && push.wants.evenings && 'Du wirst kurz vorher erinnert.'}</Coming>
        {byHand && <Field label="Link zum Abend" readOnly value={eveningUrl(e.id)} onChange={() => undefined} onFocus={(event) => event.currentTarget.select()} />}
        <div className="replay-choices">
          {open ? (
            <>
              <Button size="l" onClick={() => void share()}>Link teilen</Button>
              <Button kind="main" size="l" data-qa="evening-table" onClick={() => navigate(`/room/${e.code}`)}>Zum Tisch</Button>
            </>
          ) : (
            <>
              <Button size="l" data-qa="evening-calendar" href={`${__APP_SERVER__ ?? ''}/api/evenings/${e.id}/abend.ics`}>In den Kalender</Button>
              <Button kind="main" size="l" data-qa="evening-share" onClick={() => void share()}>Freunde einladen</Button>
            </>
          )}
        </div>
        <div className="evening-more">
          {!open && !push.wants.evenings && (push.way === 'open' || PUSH_HINT[push.way]) && (
            <Button kind="text" icon="bell" data-qa="evening-remind" onClick={() => void remindMe()}>Erinnere mich</Button>
          )}
          <Button kind="text" data-qa="evening-out" loading={busy === 'no'} onClick={() => say(false)}>Ich kann doch nicht</Button>
        </div>
      </>
    );
  }

  return (
    <ReplayTable
      state={table}
      seat={you ? 0 : null}
      onInvite={() => void share()}
      overlay={
        <div className="evening-date" data-qa="evening-date">
          <span>{day}</span>
          <strong className="num">{clock}</strong>
        </div>
      }
      corner={
        <>
          {e.mine && (
            <>
              <IconButton icon="clock" label="Termin verschieben" data-qa="evening-move" onClick={() => { setStart(toLocalInput(e.startMs)); setNote(null); setStep('move'); }} />
              <IconButton icon="trash" label="Abend absagen" data-qa="evening-call-off" onClick={() => { setNote(null); setStep('call-off'); }} />
            </>
          )}
          <IconButton icon="close" label="Zur Lobby" hint="left" onClick={() => navigate('/')} />
        </>
      }
      dock={<div className="replay-dock evening-dock" data-qa="evening-dock">{dock}</div>}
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
