/** The share sheet of the device. */
import type { SheetResult } from '../types';

/** A phone hands a link straight to its own share sheet; a computer copies it. */
export const hasShareSheet = (): boolean =>
  typeof navigator !== 'undefined' && typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches;

async function show(what: ShareData): Promise<SheetResult> {
  try {
    await navigator.share(what);
    return 'closed';
  } catch (e) {
    const name = e instanceof DOMException ? e.name : '';
    return name === 'AbortError' ? 'closed' : name === 'NotAllowedError' ? 'again' : 'none';
  }
}

export const showLink = async (link: { title: string; url: string }): Promise<SheetResult> => (hasShareSheet() ? show(link) : 'none');

export async function showPicture(picture: Blob, name: string, title: string): Promise<SheetResult> {
  const files = [new File([picture], name, { type: picture.type })];
  return hasShareSheet() && navigator.canShare?.({ files }) ? show({ files, title }) : 'none';
}
