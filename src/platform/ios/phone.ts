import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { PokerClub } from './pokerClub';

/** Whether it is felt decides the iPhone (Settings, Sounds & Haptics). */
export const canVibrate: boolean = true;
export const ownsScreen: boolean = true;

/** None of this matters enough to disturb the game when it fails. */
const quietly = (call: Promise<void>) => void call.catch(() => undefined);

export const buzz = (): void => quietly(Haptics.impact({ style: ImpactStyle.Medium }));
export const tick = (): void => quietly(Haptics.impact({ style: ImpactStyle.Light }));
/** Ends by itself in the background: whoever comes back asks again. */
export const keepAwake = (on: boolean): void => quietly(PokerClub.keepAwake({ on }));
