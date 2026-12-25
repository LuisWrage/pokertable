import { useCallback, useEffect, useMemo, useState } from 'react';
import { spotAt, type DailyAnswer, type DailyStanding } from '../../../shared/daily/dailySpot';
import { replayFrames } from '../../../shared/replay/handReplay';
import { fmtInt } from '../../../shared/utils/format';
import { useCroupierProgress } from '../../croupier/introProgress';
import { answerOf, keepAnswer } from '../../daily/ownAnswer';
import { ANSWERS, dailyWords, othersLine } from '../../daily/words';
import { DAILY_PATH, type Navigate } from '../../hooks/useRoute';
import { knownVisitor, visitor } from '../../replay/ownHands';
import { useReplay } from '../../replay/useReplay';
import { preloadTables, preloadTableSprites } from '../../utils/assetPreloader';
import { askServer } from '../../utils/ownServer';
import { shareLink } from '../../utils/shareLink';
import CroupierPortrait from '../croupier/CroupierPortrait';
import HudIcon from '../hud/HudIcon';
import ReplayTable from './ReplayTable';

/** The hand of the day: it plays up to the player's decision, they answer once, and the odds say why. */
export default function DailyPage({ navigate }: { navigate: Navigate }) {
  const [spot] = useState(() => spotAt(Date.now()));
  const [answer, setAnswer] = useState<DailyAnswer | null>(() => answerOf(spot.day));
  const [others, setOthers] = useState<Pick<DailyStanding, 'all' | 'friends'>>({});
  const [copied, setCopied] = useState(false);
  const { on: croupierOn } = useCroupierProgress();
  // The frame before the last action is the question. The street it is asked on is played; whoever knows the answer sees where it was asked.
  const [frames] = useState(() => {
    const upTo = replayFrames(spot.replay).slice(0, spot.replay.actions.length);
    const street = upTo.findIndex((f) => f.mark === upTo.at(-1)!.mark);
    return upTo.slice(answer ? -1 : Math.max(0, street - 1));
  });
  const player = useReplay(frames);
  const words = useMemo(() => dailyWords(spot, answer ?? spot.best), [spot, answer]);

  const take = useCallback((standing: DailyStanding) => {
    if (standing.day !== spot.day || !standing.answer) return;
    keepAnswer({ day: spot.day, answer: standing.answer });
    setAnswer(standing.answer);
    setOthers(standing);
  }, [spot.day]);
  useEffect(() => {
    preloadTableSprites();
    preloadTables();
    const stop = new AbortController();
    const guest = knownVisitor();
    void askServer(`/api/daily${guest ? `?visitor=${guest}` : ''}`, { signal: stop.signal }).then((a) => {
      if (!stop.signal.aborted && a.kind === 'ok') take(a.body as DailyStanding);
    });
    return () => stop.abort();
  }, [take]);
  const choose = (chosen: DailyAnswer) => {
    keepAnswer({ day: spot.day, answer: chosen });
    setAnswer(chosen);
    void askServer('/api/daily', { method: 'POST', body: { day: spot.day, answer: chosen, visitor: visitor() } }).then((a) => {
      if (a.kind === 'ok') take(a.body as DailyStanding);
    });
  };
  const right = answer === spot.best;
  const share = async () => {
    const done = await shareLink({ title: right ? 'Hand des Tages: Ich lag richtig. Und du?' : 'Hand des Tages: Ich lag daneben. Und du?', url: window.location.origin + DAILY_PATH });
    setCopied(done === 'copied');
  };

  const dock = answer ? (
    <div className="replay-dock daily-dock" data-qa="daily-result">
      <div className="daily-result" role="status">
        {croupierOn && <CroupierPortrait pose={right ? 'joy' : 'oops'} />}
        <div>
          <p className="daily-title">{words.title}</p>
          <p>{words.why}</p>
          <p className="daily-others">{othersLine(others)}</p>
        </div>
      </div>
      <div className="replay-choices">
        <button type="button" className="kd-btn is-secondary" data-qa="daily-share" onClick={() => void share()}>{copied ? 'Link kopiert' : 'Freunde fragen'}</button>
        <button type="button" className="kd-btn is-primary" data-qa="daily-play" onClick={() => navigate('/')}>Selbst spielen</button>
      </div>
    </div>
  ) : (
    <div className="replay-dock daily-dock" data-qa={player.over ? 'daily-question' : 'daily-playing'}>
      <p className="replay-sentence" role="status">{player.over ? words.question : 'Hand des Tages. Gleich entscheidest du.'}</p>
      {player.over && (
        <div className="replay-choices">
          {spot.options.map((o) => (
            <button key={o} type="button" className="kd-btn is-secondary" data-qa={`choice-${o}`} onClick={() => choose(o)}>
              {ANSWERS[o]}
              {(o === 'call' || o === 'bet') && <span className="kd-num">{fmtInt(spot.price)}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
  return (
    <ReplayTable
      state={player.state}
      seat={0}
      own
      corner={
        <button type="button" className="m-icon" aria-label="Zur Lobby" data-qa="daily-close" onClick={() => navigate('/')}>
          <HudIcon name="close" />
        </button>
      }
      dock={dock}
    />
  );
}
