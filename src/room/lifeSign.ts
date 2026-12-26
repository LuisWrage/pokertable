/**
 * A line can be dead while the socket still says it is open: the phone slept, or went from Wi-Fi to mobile data. So the
 * page asks the table for a sign of life, at once when somebody comes back and now and then while they look at it.
 */
import type PartySocket from 'partysocket';
import { isPageVisible } from '../hooks/usePageVisible';

const EVERY_MS = 15_000;
/** The table answers in a moment. Whatever else it says counts too. */
const PATIENCE_MS = 3000;

type Line = Pick<PartySocket, 'readyState' | 'OPEN' | 'send' | 'reconnect' | 'addEventListener' | 'removeEventListener'>;

/** Returns the way to stop. */
export function askForLife(line: Line): () => void {
  let waiting: ReturnType<typeof setTimeout> | undefined;
  const heard = () => {
    clearTimeout(waiting);
    waiting = undefined;
  };
  const ask = () => {
    if (waiting !== undefined || !isPageVisible() || line.readyState !== line.OPEN) return;
    line.send('ping');
    waiting = setTimeout(() => {
      waiting = undefined;
      line.reconnect();
    }, PATIENCE_MS);
  };
  const often = setInterval(ask, EVERY_MS);
  line.addEventListener('message', heard);
  line.addEventListener('close', heard);
  document.addEventListener('visibilitychange', ask);
  window.addEventListener('online', ask);
  return () => {
    heard();
    clearInterval(often);
    line.removeEventListener('message', heard);
    line.removeEventListener('close', heard);
    document.removeEventListener('visibilitychange', ask);
    window.removeEventListener('online', ask);
  };
}
