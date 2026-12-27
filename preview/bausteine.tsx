/** Every component in every state, on the floor and on ivory: `npm run dev`, then /preview/bausteine.html. */
import '@fontsource-variable/hepta-slab';
import '@fontsource-variable/instrument-sans/standard.css';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/styles/index.css';
import { fmtInt } from '../shared/utils/format';
import Drawer from '../src/components/common/Drawer';
import type { Preset } from '../src/components/common/game';
import QuickSizes from '../src/components/hud/QuickSizes';
import Qty from '../src/components/lobby/Qty';
import Avatar from '../src/components/ui/Avatar';
import Button, { type ButtonKind } from '../src/components/ui/Button';
import Choice from '../src/components/ui/Choice';
import DateField from '../src/components/ui/DateField';
import Dialog from '../src/components/ui/Dialog';
import EmptyState from '../src/components/ui/EmptyState';
import Field from '../src/components/ui/Field';
import Icon, { type IconName } from '../src/components/ui/Icon';
import { SHAPES } from '../src/components/ui/iconShapes';
import IconButton from '../src/components/ui/IconButton';
import { KyotoSwitch, KyotoSwitchRow } from '../src/components/ui/KyotoSwitch';
import Loader from '../src/components/ui/Loader';
import Nav from '../src/components/ui/Nav';
import Note from '../src/components/ui/Note';
import Progress from '../src/components/ui/Progress';
import Skeleton, { SkeletonRows } from '../src/components/ui/Skeleton';
import Tag from '../src/components/ui/Tag';
import TimeBar from '../src/components/ui/TimeBar';
import Toast from '../src/components/ui/Toast';
import Toggle from '../src/components/ui/Toggle';
import Window from '../src/components/ui/Window';

function Part({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="part">
      <h2 className="ui-heading">{title}</h2>
      {note && <p className="ui-text is-soft">{note}</p>}
      {children}
    </section>
  );
}

const Sample = ({ name, wide, children }: { name: string; wide?: boolean; children: ReactNode }) => (
  <figure className={wide ? 'is-wide' : undefined}>
    {children}
    <figcaption>{name}</figcaption>
  </figure>
);

const KINDS: Array<[ButtonKind, string, string, IconName]> = [
  ['main', 'Haupt', 'Platz nehmen', 'seat'],
  ['side', 'Neben', 'Tisch erstellen', 'plus'],
  ['quiet', 'Leise', 'Zurück', 'arrow-left'],
  ['friend', 'Freunde', 'Einladen', 'friend-add'],
  ['danger', 'Endgültig', 'Konto löschen', 'trash'],
  ['text', 'Text', 'Regeln ansehen', 'info'],
];

const BETS: Preset[] = [
  { id: 'p0.5', label: '½ Pot', amount: null, off: 'zu klein' },
  { id: 'p0.75', label: '¾ Pot', amount: 150 },
  { id: 'pot', label: 'Pot', amount: 200 },
  { id: 'allin', label: 'All-In', amount: 1340 },
];
const PLAYERS = [2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ value: n, label: String(n) }));
const TABS = [
  { value: 'casual', label: 'Casual' },
  { value: 'competitive', label: 'Competitive' },
  { value: 'challenges', label: 'Challenges', news: 'Neue Challenges' },
  { value: 'rangliste', label: 'Rangliste' },
  { value: 'atelier', label: 'Atelier' },
] as const;

/** Looks like the slider at the table, without its logic. */
function Slider({ at, state, off }: { at: number; state?: string; off?: boolean }) {
  return (
    <div className="ui-slider" data-state={state} aria-disabled={off} style={{ '--frac': at, width: 240 } as CSSProperties}>
      <span className="ui-slider-track">
        <span className="ui-slider-fill" />
        <span className="ui-slider-rail">
          <span className="ui-slider-thumb" />
        </span>
      </span>
    </div>
  );
}

/** Everything that stands on the floor and on ivory alike. */
function Parts() {
  const [blinds, setBlinds] = useState('10/20');
  const [seats, setSeats] = useState(6);
  const [start, setStart] = useState('now');
  const [tab, setTab] = useState<(typeof TABS)[number]['value']>('competitive');
  const [on, setOn] = useState(true);
  const [name, setName] = useState('Luzie');
  const [when, setWhen] = useState('2026-12-28T20:00');
  const [code, setCode] = useState('QA23');
  const [fold, setFold] = useState(true);
  const [size, setSize] = useState(150);
  return (
    <>
      <Part title="Knopf">
        <div className="states">
          {KINDS.map(([kind, title, word, icon]) => (
            <div className="state-row" key={kind}>
              <b>{title}</b>
              <div className="samples">
                <Sample name="normal"><Button kind={kind}>{word}</Button></Sample>
                <Sample name="darüber"><Button kind={kind} data-state="hover">{word}</Button></Sample>
                <Sample name="gedrückt"><Button kind={kind} data-state="pressed">{word}</Button></Sample>
                <Sample name="Fokus"><Button kind={kind} data-state="focus">{word}</Button></Sample>
                <Sample name="aus"><Button kind={kind} disabled>{word}</Button></Sample>
                <Sample name="lädt"><Button kind={kind} loading>{word}</Button></Sample>
                <Sample name="mit Zeichen"><Button kind={kind} icon={icon}>{word}</Button></Sample>
              </div>
            </div>
          ))}
          <div className="state-row">
            <b>Größen</b>
            <div className="samples">
              <Sample name="klein"><Button size="s">Zuschauen</Button></Sample>
              <Sample name="klein, lädt"><Button size="s" loading>Zuschauen</Button></Sample>
              <Sample name="normal"><Button>Zuschauen</Button></Sample>
              <Sample name="groß"><Button size="l">Zuschauen</Button></Sample>
              <Sample name="groß und gelb, in Hepta"><Button kind="main" size="l">Tisch öffnen</Button></Sample>
            </div>
          </div>
        </div>
      </Part>

      <div className="two">
        <Part title="Aktionen am Tisch" note="Gleich breit, gleich hoch, immer am selben Fleck. Gewählt ist ein Betrag, also ist der Raise gelb und nennt ihn.">
          <div style={{ maxWidth: 420 }}>
            <QuickSizes presets={BETS} value={size} fmt={fmtInt} onPick={setSize} />
          </div>
          <div className="act-keys" style={{ maxWidth: 420 }}>
            <Button kind="quiet" size="l" display>Fold</Button>
            <Button size="l" display amount="50">Call</Button>
            <Button kind="main" size="l" amount={fmtInt(size)}>Raise</Button>
          </div>
          <div className="act-pre" style={{ maxWidth: 420 }}>
            <Toggle on={fold} onChange={setFold}>Check oder Fold</Toggle>
            <Toggle on={false} onChange={() => {}}>Auto-Check</Toggle>
          </div>
        </Part>
        <Part title="Werkzeug" note="Zeichen ohne Fläche, 44 groß.">
          <div className="samples">
            <Sample name="normal"><IconButton icon="menu" label="Menü" /></Sample>
            <Sample name="darüber"><IconButton icon="sound" label="Ton aus" data-state="hover" /></Sample>
            <Sample name="gedrückt"><IconButton icon="face" label="Sticker" data-state="pressed" /></Sample>
            <Sample name="Fokus"><IconButton icon="close" label="Schließen" data-state="focus" /></Sample>
            <Sample name="aus"><IconButton icon="ranking" label="Rangliste" disabled /></Sample>
            <Sample name="stumm"><IconButton icon="sound" label="Ton an" off /></Sample>
            <Sample name="ohne Sticker"><IconButton icon="sticker" label="Sticker an" off /></Sample>
          </div>
        </Part>
      </div>

      <Part title="Rinne mit Stein" note="Eine Reihe zur Wahl. Die Hauptnavigation ist dieselbe Rinne.">
        <Nav items={TABS} value={tab} onChange={setTab} label="Hauptnavigation" />
        <div className="two">
          <div className="stack">
            <Choice label="Blinds" options={[{ value: '5/10', label: '5/10' }, { value: '10/20', label: '10/20' }, { value: '25/50', label: '25/50', locked: 'Dafür brauchst du 5.000 Chips.' }]} value={blinds} onChange={setBlinds} />
            <Choice label="Plätze" options={PLAYERS} value={seats} onChange={setSeats} />
          </div>
          <div className="stack">
            <Choice label="Beginn" options={[{ value: 'now', label: 'Jetzt', note: 'sofort offen' }, { value: 'later', label: 'Später', note: 'Tag und Uhrzeit' }]} value={start} onChange={setStart} />
            <Choice size="s" label="Zustände" options={[{ value: 'a', label: 'gewählt' }, { value: 'b', label: 'darüber', data: { 'data-state': 'hover' } }, { value: 'c', label: 'Fokus', data: { 'data-state': 'focus' } }, { value: 'd', label: 'gesperrt', locked: 'Erst ab Silber.' }]} value="a" onChange={() => {}} />
          </div>
        </div>
      </Part>

      <div className="two">
        <Part title="Schalter">
          <div className="samples">
            <Sample name="aus"><KyotoSwitch checked={false} onChange={() => {}} aria-label="Aus" /></Sample>
            <Sample name="an"><KyotoSwitch checked onChange={() => {}} aria-label="An" /></Sample>
            <Sample name="gesperrt, aus"><KyotoSwitch checked={false} disabled onChange={() => {}} aria-label="Gesperrt" /></Sample>
            <Sample name="gesperrt, an"><KyotoSwitch checked disabled onChange={() => {}} aria-label="Gesperrt" /></Sample>
          </div>
          <div>
            <KyotoSwitchRow checked={on} onChange={setOn} label="Vibrieren" note="Kurz, wenn du dran bist" />
            <KyotoSwitchRow checked={!on} onChange={(next) => setOn(!next)} label="Sticker und Würfe" />
            <KyotoSwitchRow checked={false} disabled onChange={() => {}} label="Nachrichten" note="Dein Browser lässt keine zu." />
          </div>
        </Part>
        <Part title="Regler">
          <div className="samples is-wide">
            <Sample name="Anfang"><Slider at={0} /></Sample>
            <Sample name="Mitte"><Slider at={0.45} /></Sample>
            <Sample name="gezogen, Ende"><Slider at={1} state="pressed" /></Sample>
            <Sample name="Fokus"><Slider at={0.3} state="focus" /></Sample>
            <Sample name="aus"><Slider at={0.3} off /></Sample>
          </div>
        </Part>
      </div>

      <Part title="Eingabefeld">
        <div className="two">
          <div className="stack" style={{ gap: 24 }}>
            <Field label="Dein Name" value={name} onChange={setName} hint="So sehen dich die anderen am Tisch." />
            <Field label="Tisch-Passwort" type="password" placeholder="Passwort" value="" onChange={() => {}} />
            <Field label="Startstack" type="number" inputMode="numeric" value="1000" unit="Chips" onChange={() => {}} />
            <DateField label="Termin" value={when} onChange={setWhen} hint="Tippen öffnet die Auswahl des Geräts, Ziffern und Pfeile gehen auch." />
          </div>
          <div className="stack" style={{ gap: 24 }}>
            <Field label="Einladungscode" value={code} onChange={setCode} action={<Button>Beitreten</Button>} error="Der Code passt zu keinem Tisch. Prüfe ihn oder frag noch einmal nach dem Link." />
            <DateField label="Termin, noch leer" value="" onChange={() => {}} />
            <DateField label="Termin mit Fehler" value="2026-12-26T20:00" onChange={() => {}} error="Der Termin liegt in der Vergangenheit. Wähle einen späteren." />
            <Field label="Fester Wert" value="Nur der Host kann das ändern" disabled onChange={() => {}} />
          </div>
        </div>
      </Part>

      <div className="two">
        <Part title="Fortschritt" note="Bis zehn Schritte echte Felder, darüber ein glatter Balken.">
          <div className="stack">
            <Progress value={0} max={1} label="Gewinne mit 7-2" />
            <Progress value={2} max={5} label="Drilling" />
            <Progress value={7} max={10} label="Siege" />
            <Progress value={62} max={100} label="Hände" />
            <Progress value={340} max={800} label="Weg nach Gold">340 von 800 RP</Progress>
            <Progress value={3} max={3} label="Drei in Folge">Geschafft</Progress>
          </div>
        </Part>
        <Part title="Zeit für eine Antwort">
          <div className="stack">
            <Sample name="gerade begonnen" wide><TimeBar deadlineTs={Date.now() + 20_000} totalMs={20_000} /></Sample>
            <Sample name="angehalten" wide><TimeBar deadlineTs={null} totalMs={20_000} /></Sample>
            <Sample name="letzte fünf Sekunden" wide><TimeBar deadlineTs={Date.now() + 4_800} totalMs={20_000} /></Sample>
          </div>
        </Part>
      </div>

      <div className="two">
        <Part title="Laden">
          <Loader>Dein Tisch wird gedeckt …</Loader>
          <Loader inline>Verbinde neu …</Loader>
          <SkeletonRows rows={2} action />
          <div className="samples"><Skeleton shape="key" w="120px" /><Skeleton shape="block" w="160px" h="44px" /></div>
        </Part>
        <Part title="Personen">
          <div>
            <div className="ui-row">
              <Avatar name="Mina" rim="/assets/raster/stool-gold.webp" here />
              <span className="ui-row-text"><span className="ui-row-name">Mina</span><span className="ui-row-note">Online</span></span>
              <Button kind="friend" size="s">Einladen</Button>
            </div>
            <div className="ui-row">
              <Avatar name="riverqueen" rim="/assets/raster/stool-silber.webp" here />
              <span className="ui-row-text"><span className="ui-row-name">riverqueen</span><span className="ui-row-note">Spielt gerade</span></span>
              <Button kind="friend" size="s" icon="eye">Zuschauen</Button>
            </div>
            <div className="ui-row is-own on-ivory">
              <Avatar name="Luzie" />
              <span className="ui-row-text"><span className="ui-row-name">Luzie</span><span className="ui-row-note">Silber</span></span>
              <Tag>Du</Tag>
              <Qty value="340" unit="RP" />
            </div>
          </div>
          <div className="samples">
            <Avatar name="Österreich" size={32} /><Avatar name="Tobi" /><Avatar name="Kenji" size={72} /><Avatar name="Aiko" size={72} rim="/assets/raster/stool-meister.webp" here />
          </div>
        </Part>
      </div>

      <div className="two">
        <Part title="Marke und Betrag">
          <div className="samples">
            <Tag>Host</Tag><Tag>Du</Tag><Tag icon="afk">AFK</Tag><Tag tone="good" icon="check">Angelegt</Tag><Tag tone="warn">Pause</Tag><Tag tone="bad">Zu wenig Chips</Tag><Tag tone="info">Neu</Tag>
          </div>
          <div className="samples is-wide" style={{ alignItems: 'baseline' }}>
            <Qty value="5.000" unit="Chips" /><Qty value="1.340" unit="Chips" size="l" /><Qty value="+340" unit="Chips" tone="good" size="l" /><Qty value="−170" unit="Chips" tone="bad" size="l" /><Qty value="+18" unit="RP" tone="good" size="xl" />
          </div>
        </Part>
        <Part title="Hinweis im Formular">
          <div className="stack">
            <Note>Der Tisch ist voll. Schau zu, bis ein Platz frei wird.</Note>
            <Note tone="warn">Deine Verbindung wackelt. Dein Zug bleibt stehen.</Note>
            <Note tone="good">Gespeichert.</Note>
            <Note tone="info">Freunde sehen, an welchem Tisch du sitzt.</Note>
          </div>
        </Part>
      </div>

      <Part title="Leer und Fehler">
        <div className="two">
          <EmptyState mark="seat" title="Hier stehen deine Freunde" action={<Button kind="friend" icon="friend-add">Freund einladen</Button>}>Schick jemandem deinen Link. Sobald er angenommen ist, siehst du, wer gerade spielt.</EmptyState>
          <EmptyState mark="cards" title="Noch keine Hand gespielt" action={<Button>An einen Tisch</Button>}>Nach der ersten Hand kannst du sie hier noch einmal ansehen.</EmptyState>
          <EmptyState mark="offline" title="Der Tisch ist gerade nicht zu erreichen" action={<Button icon="reload">Noch einmal versuchen</Button>}>Prüfe dein Internet. Dein Platz bleibt zwei Minuten frei.</EmptyState>
          <EmptyState mark="chips" title="Deine Chips sind aufgebraucht">Morgen um 8 Uhr liegen wieder 1.000 bereit.</EmptyState>
        </div>
        <EmptyState size="page" mark="seat" title="Dieser Pokerabend ist abgesagt" action={<Button kind="main" size="l">Zur Lobby</Button>}>So steht es, wenn sonst nichts auf dem Bildschirm ist.</EmptyState>
      </Part>
    </>
  );
}

const COLOURS: Array<[string, string[]]> = [
  ['Boden', ['ground', 'ground-lit', 'ground-deep', 'ground-recess', 'ground-edge', 'ground-raised', 'ground-raised-hover']],
  ['Elfenbein und Tinte', ['ivory', 'ivory-paper', 'ivory-sand', 'ivory-edge', 'mist', 'mist-dim', 'ink', 'ink-off', 'ink-face']],
  ['Jetzt', ['now', 'now-hover', 'now-edge']],
  ['Bedeutung', ['good', 'bad', 'warn', 'info', 'good-on-ivory', 'bad-on-ivory', 'warn-on-ivory', 'info-on-ivory', 'bad-face']],
  ['Tuch', ['cloth', 'cloth-green', 'cloth-bordeaux']],
];
const SIZES = ['40', '30', '24', '20', '17', '15', '13', '11'];

function Values() {
  const css = getComputedStyle(document.documentElement);
  return (
    <>
      <Part title="Farben">
        {COLOURS.map(([title, names]) => (
          <div className="stack" key={title}>
            <h3 className="ui-subheading">{title}</h3>
            <div className="swatches">
              {names.map((name) => (
                <figure className="swatch" key={name}>
                  <i style={{ background: `var(--${name})` }} />
                  <figcaption>{name}<br />{css.getPropertyValue(`--${name}`).trim()}</figcaption>
                </figure>
              ))}
            </div>
          </div>
        ))}
      </Part>
      <div className="two">
        <Part title="Hepta Slab" note="Überschriften, die drei Aktionen, große Beträge.">
          <div className="scale" style={{ fontFamily: 'var(--font-display)', fontWeight: 720, letterSpacing: '-0.02em', lineHeight: 1.15 }}>
            {SIZES.slice(0, 5).map((s) => (
              <div key={s}><span>{s}</span><b style={{ fontSize: `var(--text-${s})`, fontWeight: 'inherit' }}>Du bist am Zug</b></div>
            ))}
            <div><span>20</span><b className="num" style={{ fontSize: 20, fontWeight: 'inherit' }}>0123456789 1.340 € +340 −170 5×2</b></div>
            <div><span>20</span><b style={{ fontSize: 20, fontWeight: 'inherit' }}>½ ¾ ⅓ äöü ÄÖÜ ß „Straße“</b></div>
          </div>
        </Part>
        <Part title="Instrument Sans" note="Alles andere. 500 Text, 600 betont, 700 Knöpfe und Namen.">
          <div className="scale">
            {SIZES.slice(3).map((s, i) => (
              <div key={s}><span>{s}</span><b style={{ fontSize: `var(--text-${s})`, fontWeight: [700, 600, 500, 500, 600][i] }}>Erst zuschauen, dann mit 100 BB einsteigen</b></div>
            ))}
            <div><span>17</span><b className="num" style={{ fontSize: 17, fontWeight: 600 }}>0123456789 1.340 € +340 −170 5×2</b></div>
            <div><span>17</span><b className="num" style={{ fontSize: 17, fontWeight: 600 }}>1111111111 9.999 € ½ ¾ ⅓ Pot</b></div>
            <div><span>17</span><b style={{ fontSize: 17, fontWeight: 600 }}>äöü ÄÖÜ ß „Straße“ · Łukasz Žižka</b></div>
            <div><span>15</span><b style={{ fontSize: 15, fontWeight: 700, fontStretch: '84%' }}>Maximilian-Alexan (schmal, im Sitz)</b></div>
          </div>
        </Part>
      </div>
      <div className="two">
        <Part title="Abstände">
          <div className="scale bar">
            {[1, 2, 3, 4, 5, 6, 8, 12].map((n) => <div key={n}><span>{n * 4}</span><i style={{ width: `var(--space-${n})` }} /></div>)}
          </div>
        </Part>
        <Part title="Radien und Dicken">
          <div className="samples">
            {['tag', 'stone', 'key', 'sheet'].map((r) => (
              <Sample key={r} name={r}><i style={{ display: 'block', width: 72, height: 48, background: 'var(--fill)', borderRadius: `var(--radius-${r})` }} /></Sample>
            ))}
          </div>
          <div className="samples">
            {['quiet', 'side', 'main'].map((t) => (
              <Sample key={t} name={`Dicke ${t}`}><i style={{ display: 'block', width: 72, height: 44, marginBottom: 6, background: 'var(--fill)', borderRadius: 'var(--radius-key)', boxShadow: `0 var(--thick-${t}) 0 var(--fill-edge)` }} /></Sample>
            ))}
          </div>
        </Part>
      </div>
      <Part title="Zeichen" note="Ein Satz, Strich 2,25, in 16, 20 und 24.">
        <div className="icons">
          {(Object.keys(SHAPES) as Array<keyof typeof SHAPES>).filter((n): n is IconName => n !== 'sound-off').map((n) => (
            <Sample key={n} name={n}><span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Icon name={n} size={24} /><Icon name={n} /><Icon name={n} size={16} /></span></Sample>
          ))}
        </div>
      </Part>
    </>
  );
}

function Windows() {
  const [open, setOpen] = useState<'' | 'dialog' | 'drawer' | 'sheet'>('');
  const close = () => setOpen('');
  return (
    <>
      <Part title="Fenster, Dialog, Schublade" note="Elfenbein wird dir gereicht, die Schublade ist ein Teil des Raums.">
        <div className="two">
          <div className="scene" style={{ background: 'color-mix(in srgb, var(--scrim), var(--ground) 14%)' }}>
            <Window title="Diesen Tisch verlassen?" style={{ width: 'min(400px, 100%)', boxShadow: 'none' }} actions={<><Button kind="main">Hier bleiben</Button><Button kind="quiet">Tisch verlassen</Button></>}>
              <p>Die laufende Hand geht ohne dich weiter. Deine 1.340 Chips bleiben im Spiel, bis sie vorbei ist.</p>
            </Window>
          </div>
          <div className="scene">
            <Window title="Mina" onClose={close} style={{ width: 'min(320px, 100%)' }}>
              <div className="ui-row" style={{ gap: 16 }}><Avatar name="Mina" size={72} rim="/assets/raster/stool-gold.webp" here /><span className="ui-row-text"><span className="ui-row-name">Gold, 1.180 RP</span><span className="ui-row-note">Online</span></span></div>
              <Button kind="friend" icon="friend-add" wide>Freund hinzufügen</Button>
            </Window>
          </div>
        </div>
        <div className="samples">
          <Button onClick={() => setOpen('dialog')}>Dialog öffnen</Button>
          <Button onClick={() => setOpen('drawer')}>Schublade öffnen</Button>
          <Button onClick={() => setOpen('sheet')}>Blatt öffnen</Button>
        </div>
        <Dialog open={open === 'dialog'} onClose={close} title="Diesen Tisch verlassen?" actions={<><Button kind="main" onClick={close}>Hier bleiben</Button><Button kind="quiet" onClick={close}>Tisch verlassen</Button></>}>
          <p>Die laufende Hand geht ohne dich weiter.</p>
        </Dialog>
        <Drawer open={open === 'drawer' || open === 'sheet'} sheet={open === 'sheet'} title="Menü" onClose={close} footer={<Button kind="quiet" icon="exit" wide onClick={close}>Zur Lobby</Button>}>
          <section className="stack">
            <h3 className="ui-subheading">Mein Platz</h3>
            <div className="ui-actions"><Button>Aussetzen</Button><Button kind="quiet">Tisch verlassen</Button></div>
          </section>
          <section>
            <h3 className="ui-subheading">Einstellungen</h3>
            <KyotoSwitchRow checked onChange={() => {}} label="Ton" />
            <KyotoSwitchRow checked={false} onChange={() => {}} label="Vibrieren" note="Kurz, wenn du dran bist" />
          </section>
        </Drawer>
      </Part>
      <Part title="Meldung" note="Fünf Sekunden, ein fester Platz oben, höchstens ein Satz.">
        <div className="messages">
          <div className="ui-toasts">
            <Toast tone="good">Link kopiert</Toast>
            <Toast busy>Verbinde neu mit dem Tisch …</Toast>
            <Toast tone="bad">Das Passwort stimmt nicht. Frag den Host danach.</Toast>
            <Toast tone="warn">Noch 20 Sekunden, dann setzt du aus.</Toast>
          </div>
          <Toast icon="friend-add" actions={<><Button kind="friend" size="s">Annehmen</Button><Button kind="quiet" size="s">Ablehnen</Button></>}>Mina möchte mit dir befreundet sein</Toast>
        </div>
      </Part>
    </>
  );
}

export function Bausteine() {
  return (
    <main className="page">
      <header>
        <h1 className="ui-title">Bausteine</h1>
        <p className="ui-text is-soft">Was man drücken kann, hat Dicke. Was man nur liest, liegt flach.</p>
      </header>
      <Parts />
      <Windows />
      <div className="sheet on-ivory">
        <h1 className="ui-title">Dasselbe auf Elfenbein</h1>
        <Parts />
      </div>
      <Values />
    </main>
  );
}

export const mount = (root: HTMLElement) => createRoot(root).render(<Bausteine />);
