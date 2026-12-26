/**
 * A line can be dead while the socket still says it is open: the phone slept, or went from Wi-Fi to mobile data. So the
 * page asks the table for a sign of life, at once when somebody comes back and now and then while they look at it.
 */
import type PartySocket from 'partysocket';
import { isPageVisible } from '../hooks/usePageVisible';

const EVERY_MS = 15_000;
/** The table answers in a moment. Whatever else it says counts too. Patience is counted in seconds the page was awake for:
    after one long stall the answer may already lie there, unread. */
const SECOND_MS = 1000;
/** Whoever comes back wants to play on, and the line is likely dead. */
const PATIENCE_BACK = 3;
/** In the middle of a visit it is more likely slow than dead, and a new connection would be slower still. */
const PATIENCE_NOW_AND_THEN = 8;

type Line = Pick<PartySocket, 'readyState' | 'OPEN' | 'send' | 'reconnect' | 'addEventListener' | 'removeEventListener'>;

/** Returns the way to stop. */
export function askForLife(line: Line): () => void {
  let waiting: ReturnType<typeof setInterval> | undefined;
  let left = 0;
  const heard = () => {
    clearInterval(waiting);
    waiting = undefined;
  };
  const ask = (patience: number) => {
    if (!isPageVisible() || line.readyState !== line.OPEN) return;
    if (waiting !== undefined) {
      left = Math.min(left, patience);
      return;
    }
    left = patience;
    line.send('ping');
    waiting = setInterval(() => {
      left -= 1;
      if (left > 0) return;
      heard();
      line.reconnect();
    }, SECOND_MS);
  };
  const askNow = () => ask(PATIENCE_BACK);
  const often = setInterval(() => ask(PATIENCE_NOW_AND_THEN), EVERY_MS);
  line.addEventListener('message', heard);
  line.addEventListener('close', heard);
  document.addEventListener('visibilitychange', askNow);
  window.addEventListener('online', askNow);
  return () => {
    heard();
    clearInterval(often);
    line.removeEventListener('message', heard);
    line.removeEventListener('close', heard);
    document.removeEventListener('visibilitychange', askNow);
    window.removeEventListener('online', askNow);
  };
}
