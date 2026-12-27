import { useState } from 'react';
import type { PushTopic } from '../../../shared/push/types';
import { PUSH_HINT, usePush, wantPush } from '../../push/pushStore';
import { KyotoSwitchRow } from '../ui/KyotoSwitch';
import Note from '../ui/Note';

const TOPICS: ReadonlyArray<{ id: PushTopic; label: string; note: string }> = [
  { id: 'invites', label: 'Einladungen', note: 'Ein Freund lädt dich an den Tisch ein' },
  { id: 'evenings', label: 'Pokerabende', note: 'Ein Abend beginnt, wird verschoben oder abgesagt' },
  { id: 'hands', label: 'Geteilte Hände', note: 'Jemand hat auf deine Hand geantwortet' },
];

/** "Benachrichtigungen": what this device may say while the page is closed. */
export default function PushSwitches() {
  const { way, wants } = usePush();
  const [failed, setFailed] = useState(false);
  const change = (id: PushTopic, on: boolean) => void wantPush({ [id]: on }).then((ok) => setFailed(!ok));
  const hint = PUSH_HINT[way];
  if (way !== 'open' && !hint) return null;
  return (
    <section className="lc-account-group" data-qa="push-switches">
      <h2 className="ui-heading">Benachrichtigungen</h2>
      <p className="ui-text is-soft">{hint ?? 'Gilt nur für dieses Gerät, auch wenn Poker Club geschlossen ist.'}</p>
      {failed && <Note>Der Schalter wurde nicht gespeichert, der Server antwortet nicht. Versuch es gleich noch einmal.</Note>}
      {way === 'open' && TOPICS.map((t) => <KyotoSwitchRow key={t.id} label={t.label} note={t.note} checked={wants[t.id]} onChange={(on) => change(t.id, on)} />)}
    </section>
  );
}
