import { Haptics, ImpactStyle } from '@capacitor/haptics';
import type { Strength } from '../types';
import { PokerClub } from './pokerClub';

export type { Strength };

/** Whether it is felt decides the iPhone (Settings, Sounds & Haptics). */
export const canVibrate: boolean = true;
export const ownsScreen: boolean = true;

/** None of this matters enough to disturb the game when it fails. */
const quietly = (call: Promise<void>) => void call.catch(() => undefined);

const IMPACT = { light: ImpactStyle.Light, firm: ImpactStyle.Medium, strong: ImpactStyle.Heavy } as const;
/** The iPhone keeps the notches of a dial ready once they were asked for. */
let dial: Promise<void> | null = null;

export function touch(strength: Strength): void {
  if (strength !== 'tick') return quietly(Haptics.impact({ style: IMPACT[strength] }));
  dial ??= Haptics.selectionStart();
  quietly(dial.then(() => Haptics.selectionChanged()));
}
/** Ends by itself in the background: whoever comes back asks again. */
export const keepAwake = (on: boolean): void => quietly(PokerClub.keepAwake({ on }));

/** The page is painted: the logo of the start fades into it. */
export const uncover = (): void => quietly(PokerClub.uncover());
