/** What the page and the device it runs on say to each other. Both platforms use these. */
import type { PushWants } from '../../shared/push/types';

/** A request to our own server: where it goes and what tells the server who asks. */
export interface Introduced {
  url: string;
  headers: Record<string, string>;
  credentials?: RequestCredentials;
}

/**
 * `closed`: the share sheet was shown, whether something was picked or not. `again`: the browser wants a fresh tap for its
 * share sheet. `none`: there is no share sheet, or it does not work here.
 */
export type SheetResult = 'closed' | 'again' | 'none';

/**
 * The five things a hand can feel, one touch each. `select`: the next cell or notch. `light`: a tap, a switch,
 * something lands. `medium`: a bet is sent, all-in, it worked. `success`: the own win. `warning`: the own time runs out.
 */
export type Haptic = 'select' | 'light' | 'medium' | 'success' | 'warning';

/** `home`: an iPhone, where only a page on the home screen may do this. `blocked`: refused in the settings. */
export type PushWay = 'open' | 'home' | 'blocked' | 'none';

/** The notifications of this device, apart from what the player wants to hear about (push/pushStore.ts). */
export interface PushDevice {
  /** Why there is nothing to switch on. Null: there is, or nobody has to know about it. */
  readonly hint: Record<PushWay, string | null>;
  /** The address of the device may be another one every time, so the server hears it again after every start. */
  readonly renews: boolean;
  way(): PushWay;
  /** Calls back whenever `way` may have changed by itself. */
  onChange(fn: () => void): void;
  /** The player allowed it on this device. */
  allowed(): boolean;
  /** Asks the player, who has to have tapped something for it. */
  ask(): Promise<boolean>;
  /** Tells our server where this device is reached and what for. */
  register(wants: PushWants, visitor: string): Promise<boolean>;
  /** Nothing comes any more. */
  forget(): Promise<void>;
}
