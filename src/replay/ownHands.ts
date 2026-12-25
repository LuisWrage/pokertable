import { randomCode } from '../../shared/utils/randomCode';
import { deviceStore, readObject } from '../utils/browserStorage';

/** What a player without an account needs to delete a shared hand again: its key, kept in this browser only. */
const KEYS = 'pokerclub:shared-hands';
/** Tells the stickers of two guests apart. Made with the first sticker, never before. */
const VISITOR = 'pokerclub:visitor';
const MAX_KEYS = 60;

const readKeys = () => readObject<Record<string, string>>(deviceStore, KEYS, (v) => !Array.isArray(v)) ?? {};

export const keyOfHand = (id: string): string | null => readKeys()[id] ?? null;

export function keepHandKey(id: string, key: string): void {
  const others = Object.entries(readKeys()).filter(([known]) => known !== id);
  deviceStore.setItem(KEYS, JSON.stringify(Object.fromEntries([...others, [id, key]].slice(-MAX_KEYS))));
}

export function forgetHandKey(id: string): void {
  const { [id]: _gone, ...rest } = readKeys();
  deviceStore.setItem(KEYS, JSON.stringify(rest));
}

export const knownVisitor = (): string | null => deviceStore.getItem(VISITOR);

export function visitor(): string {
  const known = knownVisitor();
  if (known) return known;
  const made = randomCode(20);
  deviceStore.setItem(VISITOR, made);
  return made;
}
