import { copyText } from './copyText';

/** A phone hands a link straight to its own share sheet; a computer copies it. */
export const hasShareSheet = (): boolean =>
  typeof navigator !== 'undefined' && typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches;

/**
 * `closed`: the share sheet was shown, whether something was picked or not. `again`: the browser wants a fresh tap for its
 * share sheet. `refused`: neither sharing nor copying works here, the link has to be shown.
 */
type Shared = 'closed' | 'copied' | 'again' | 'refused';

export async function shareLink(link: { title: string; url: string }): Promise<Shared> {
  if (hasShareSheet()) {
    try {
      await navigator.share(link);
      return 'closed';
    } catch (e) {
      const name = e instanceof DOMException ? e.name : '';
      if (name === 'AbortError') return 'closed';
      if (name === 'NotAllowedError') return 'again';
    }
  }
  return (await copyText(link.url)) ? 'copied' : 'refused';
}

/** A phone hands the picture to its share sheet, a computer saves it. */
export async function sharePicture(picture: Blob, name: string, title: string): Promise<'closed' | 'saved' | 'again'> {
  const files = [new File([picture], name, { type: picture.type })];
  if (hasShareSheet() && navigator.canShare?.({ files })) {
    try {
      await navigator.share({ files, title });
      return 'closed';
    } catch (e) {
      const reason = e instanceof DOMException ? e.name : '';
      if (reason === 'AbortError') return 'closed';
      if (reason === 'NotAllowedError') return 'again';
    }
  }
  const url = URL.createObjectURL(picture);
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'saved';
}
