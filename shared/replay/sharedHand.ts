import type { HandReplay } from './handReplay';

/** Ids of shared hands, as randomCode makes them. */
export const HAND_ID = /^[2-9A-HJKMNP-Z]{20}$/;

/** GET /api/hands/<id> */
export interface SharedHand {
  id: string;
  sentence: string;
  replay: HandReplay;
  stickers: Array<{ id: string; count: number }>;
  /** The sticker this visitor left. */
  mySticker: string | null;
  /** Shared by the account that asks. */
  mine: boolean;
}

/** One hand in an album. */
export interface AlbumHand {
  id: string;
  sentence: string;
  sharedMs: number;
  stickers: number;
}

/** GET /api/hands/week: what this account and its friends shared since Monday, the one with the most stickers. */
export interface WeekHand extends AlbumHand {
  by: string;
}
