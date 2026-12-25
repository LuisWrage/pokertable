import { useMemo, useState } from 'react';
import type { LostCall } from '../../../shared/replay/lostCall';
import { useCroupierProgress } from '../../croupier/introProgress';
import { CALL_QUESTION, callTip } from '../../replay/callTip';
import CroupierPortrait from '../croupier/CroupierPortrait';

/** Under a lost hand: whether the call was right, said only when somebody asks. */
export default function CallTip({ call }: { call: LostCall }) {
  const [asked, setAsked] = useState(false);
  const { on } = useCroupierProgress();
  const tip = useMemo(() => (asked ? callTip(call) : null), [asked, call]);
  if (!tip) {
    return (
      <button type="button" className="kd-btn is-secondary is-wide" data-qa="call-question" onClick={() => setAsked(true)}>
        {CALL_QUESTION}
      </button>
    );
  }
  return (
    <div className="call-tip" role="status" data-qa="call-tip">
      {on && <CroupierPortrait pose="nod" />}
      <div>
        <p className="call-tip-title">{tip.title}</p>
        <p>{tip.text}</p>
      </div>
    </div>
  );
}
