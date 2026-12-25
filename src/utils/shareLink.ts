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
