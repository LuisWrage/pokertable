import { showLink, showPicture } from '#platform/share';
import { copyText } from './copyText';

/**
 * `closed`: the share sheet was shown, whether something was picked or not. `again`: the browser wants a fresh tap for its
 * share sheet. `refused`: neither sharing nor copying works here, the link has to be shown.
 */
type Shared = 'closed' | 'copied' | 'again' | 'refused';

export async function shareLink(link: { title: string; url: string }): Promise<Shared> {
  const sheet = await showLink(link);
  if (sheet !== 'none') return sheet;
  return (await copyText(link.url)) ? 'copied' : 'refused';
}

/** A phone hands the picture to its share sheet, a computer saves it. */
export async function sharePicture(picture: Blob, name: string, title: string): Promise<'closed' | 'saved' | 'again'> {
  const sheet = await showPicture(picture, name, title);
  if (sheet !== 'none') return sheet;
  const url = URL.createObjectURL(picture);
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'saved';
}
