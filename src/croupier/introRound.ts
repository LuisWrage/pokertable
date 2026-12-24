import { tabStore } from '../utils/browserStorage';
import { randomCode } from '../../shared/utils/randomCode';
import { isNewcomer } from '../../shared/croupier/intro';
import { progress } from './introProgress';

const FROM = 'pokerclub:intro-from';
type From = 'casual' | 'ranked';

/** Whatever round a newcomer picks, they learn in one of their own first (utils/publicCasual.ts). Null for everybody else. */
export function introRoundFor(from: From): string | null {
  const p = progress.get();
  if (!p.on || !isNewcomer(p)) return null;
  tabStore.setItem(FROM, from);
  return `INTRO-${randomCode(8)}`;
}

/** The newcomer wanted a ranked table: he is told that these hands do not count, and leads back to the lobby. */
export const introFromRanked = (): boolean => tabStore.getItem(FROM) === 'ranked';
