import { useState } from 'react';
import type { PushTopic } from '../../../shared/push/types';
import { PUSH_HINT, usePush, wantPush } from '../../push/pushStore';
import { KyotoSwitchRow } from '../ui/KyotoSwitch';

const TOPICS: ReadonlyArray<{ id: PushTopic; label: string; note?: string }> = [
  { id: 'invites', label: 'Einladungen' },
  { id: 'evenings', label: 'Pokerabende', note: 'Ein Abend beginnt, wird verschoben oder abgesagt.' },
  { id: 'hands', label: 'Geteilte Hände', note: 'Jemand hat auf deine Hand geantwortet.' },
];

/** "Benachrichtigungen": what this device may say while the page is closed. */
export default function PushSwitches() {
  const { way, wants } = usePush();
  const [failed, setFailed] = useState(false);
  const change = (id: PushTopic, on: boolean) => void wantPush({ [id]: on }).then((ok) => setFailed(!ok));
  const hint = PUSH_HINT[way] ?? (failed ? 'Das hat gerade nicht geklappt. Versuch es gleich noch einmal.' : null);
  if (way !== 'open' && !hint) return null;
  return (
    <section className="lc-account-push" data-qa="push-switches">
      <h3 className="lc-label">Benachrichtigungen</h3>
      <p>{hint ?? 'Kommen auch, wenn Poker Club zu ist. Gilt nur für dieses Gerät.'}</p>
      {way === 'open' && (
        <div className="lc-account-switches">
          {TOPICS.map((t) => <KyotoSwitchRow key={t.id} label={t.label} note={t.note} checked={wants[t.id]} onChange={(on) => change(t.id, on)} />)}
        </div>
      )}
    </section>
  );
}
