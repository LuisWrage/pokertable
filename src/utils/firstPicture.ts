/** The start of the app: its logo stands over the page until the first screen is there as a whole. */
import { uncover } from '#platform/phone';
import { STONE_SRC } from '../../shared/config/assets';
import { accountKnown } from '../account/accountStore';

/** Pictures and fonts lie in the app itself, only the account is asked over the net. Longer than this nobody waits. */
const LONGEST_MS = 2500;

const nextFrame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));

/** The first render, then who is here, then the layout that follows from it, then every picture in it, then nothing moves any more. */
async function wholeScreen(): Promise<void> {
  const root = document.getElementById('root');
  while (!root?.hasChildNodes()) await nextFrame();
  await nextFrame();
  await nextFrame();
  await Promise.all([accountKnown(), document.fonts.ready]);
  await nextFrame();
  await nextFrame();
  const floor = new Image();
  floor.src = STONE_SRC;
  await Promise.all([floor, ...document.images].map((picture) => picture.decode().catch(() => undefined)));
  // The table glides to its measured place.
  const moving = document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity);
  await Promise.all(moving.map((a) => a.finished.catch(() => undefined)));
  await nextFrame();
}

/** Called once, right after the first render was asked for. */
export async function firstPicture(): Promise<void> {
  await Promise.race([wholeScreen(), new Promise((done) => window.setTimeout(done, LONGEST_MS))]);
  // A frame is asked for before it is drawn: only the second one says that the first is on the glass.
  await nextFrame();
  await nextFrame();
  uncover();
}
