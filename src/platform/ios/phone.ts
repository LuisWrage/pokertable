import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import type { Haptic } from '../types';
import { PokerClub } from './pokerClub';

export type { Haptic };

/** Whether it is felt decides the iPhone (Settings, Sounds & Haptics). */
export const canVibrate: boolean = true;
export const ownsScreen: boolean = true;

/** None of this matters enough to disturb the game when it fails. */
const quietly = (call: Promise<void>) => void call.catch(() => undefined);

/** The iPhone keeps the notches of a dial ready once they were asked for. */
let dial: Promise<void> | null = null;

const PLAY: Record<Haptic, () => Promise<void>> = {
  select: () => {
    dial ??= Haptics.selectionStart();
    return dial.then(() => Haptics.selectionChanged());
  },
  light: () => Haptics.impact({ style: ImpactStyle.Light }),
  medium: () => Haptics.impact({ style: ImpactStyle.Medium }),
  success: () => Haptics.notification({ type: NotificationType.Success }),
  warning: () => Haptics.notification({ type: NotificationType.Warning }),
};

export function touch(haptic: Haptic): void {
  quietly(PLAY[haptic]());
}
/** Ends by itself in the background: whoever comes back asks again. */
export const keepAwake = (on: boolean): void => quietly(PokerClub.keepAwake({ on }));

/** The page is painted: the logo of the start fades into it. */
export const uncover = (): void => quietly(PokerClub.uncover());
