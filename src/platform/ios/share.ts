import { Share, type ShareOptions } from '@capacitor/share';
import type { SheetResult } from '../types';
import { PokerClub } from './pokerClub';

export const hasShareSheet = (): boolean => true;

async function show(what: ShareOptions): Promise<SheetResult> {
  try {
    await Share.share(what);
    return 'closed';
  } catch (error) {
    // The plugin has no code for it, only these words.
    return /cancell?ed|in progress/i.test((error as Error | null)?.message ?? '') ? 'closed' : 'none';
  }
}

export const showLink = (link: { title: string; url: string }): Promise<SheetResult> => show(link);

const base64 = (picture: Blob) => new Promise<string>((done, failed) => {
  const reader = new FileReader();
  reader.onload = () => done(String(reader.result).split(',')[1] ?? '');
  reader.onerror = () => failed(reader.error ?? new Error('picture not readable'));
  reader.readAsDataURL(picture);
});

/** Never `none`: the app has no folder of downloads the picture could go to instead. */
export async function showPicture(picture: Blob, name: string, title: string): Promise<SheetResult> {
  try {
    const { uri } = await PokerClub.pictureFile({ base64: await base64(picture), name });
    return (await show({ files: [uri], title })) === 'closed' ? 'closed' : 'again';
  } catch {
    return 'again';
  }
}
