/** The start of the app: its logo stands over the page until the first screen is there as a whole. */
import { uncover } from '#platform/phone';
import { STONE_SRC } from '../../shared/config/assets';

/** The pictures lie in the app itself. One that takes longer than this is no reason to wait any more. */
const LONGEST_MS = 1500;

const nextFrame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));

/** Called once, right after the first render was asked for. */
export async function firstPicture(): Promise<void> {
  await nextFrame();
  await nextFrame();
  const floor = new Image();
  floor.src = STONE_SRC;
  const pictures = [floor, ...document.images].map((picture) => picture.decode().catch(() => undefined));
  await Promise.race([Promise.all([document.fonts.ready, ...pictures]), new Promise((done) => window.setTimeout(done, LONGEST_MS))]);
  await nextFrame();
  uncover();
}
