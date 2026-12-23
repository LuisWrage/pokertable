import type { SoundEvent } from './soundEngine';

/**
 * Two emote sounds, by mood: the bright pop for everything friendly, an abstract angry growl for the
 * stickers that vent (salt, bust, bad-beat storm). Unknown ids get the pop.
 */
export const ANGRY_STICKERS: ReadonlySet<string> = new Set(['salt', 'skull', 'storm_cloud']);

export function emoteSound(emojiId: string): Extract<SoundEvent, 'stickerPop' | 'stickerAngry'> {
  return ANGRY_STICKERS.has(emojiId) ? 'stickerAngry' : 'stickerPop';
}
