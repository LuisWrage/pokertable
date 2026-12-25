/**
 * What a chat shows for a link to this site. The page is the same file for every address, so the lines a chat reads are
 * put in on the way out:
 *   GET /hand/<id>            -> the page, with the sentence of the hand and its picture
 *   GET /hand/<id>/bild.png   -> the picture
 */
import type { D1Like } from '../party/persistence/ingest';
import { netOf } from '../shared/replay/handMoment';
import { HAND_ID } from '../shared/replay/sharedHand';
import { fmtSigned } from '../shared/utils/format';
import { handPicture } from './handPicture';
import { D1HandShelf } from './handShelf';
import { logFailure } from './logFailure';

/** The files of the site (ASSETS). */
export interface SiteFiles {
  fetch(file: Request | URL): Promise<Response>;
}

interface Preview {
  title: string;
  description: string;
  /** Path on this site. */
  image: string;
}

const escaped = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Puts the lines of a preview in the place of the ones in index.html. */
export function withPreview(html: string, { title, description, image }: Preview, origin: string): string {
  const lines: Record<string, string> = { 'og:title': title, 'og:description': description, 'og:image': origin + image, 'twitter:image': origin + image };
  return html.replace(/<meta (property|name)="([^"]+)" content="[^"]*" \/>/g, (line, kind: string, name: string) =>
    Object.hasOwn(lines, name) ? `<meta ${kind}="${name}" content="${escaped(lines[name])}" />` : line);
}

async function page(request: Request, assets: SiteFiles, preview: Preview | null): Promise<Response> {
  const res = await assets.fetch(request);
  if (!preview || !(res.headers.get('Content-Type') ?? '').includes('text/html')) return res;
  const headers = new Headers(res.headers);
  headers.delete('Content-Length');
  headers.delete('ETag');
  return new Response(withPreview(await res.text(), preview, new URL(request.url).origin), { status: res.status, headers });
}

export async function handPage(request: Request, url: URL, assets: SiteFiles, db: D1Like | undefined): Promise<Response> {
  const [, id, file, ...more] = url.pathname.split('/').slice(1);
  const hand = db && HAND_ID.test(id) && request.method === 'GET'
    ? await new D1HandShelf(db).get(id, null, null, Date.now()).catch((err: unknown) => (logFailure('hand_preview_failed', err), null)) : null;
  if (file === 'bild.png' && !more.length) {
    if (!hand) return new Response('Not found', { status: 404 });
    const piece = async (name: string) => {
      const res = await assets.fetch(new URL(`/assets/preview/${name}.bin`, url));
      if (!res.ok || !res.body) throw new Error(`piece ${name} is missing`);
      return res.body;
    };
    try {
      return new Response(await handPicture(hand.replay, piece), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' } });
    } catch (err) {
      logFailure('hand_picture_failed', err);
      return Response.redirect(new URL('/og-share.jpg', url).href, 302);
    }
  }
  const { replay, sentence } = hand ?? {};
  return page(request, assets, replay && sentence ? {
    title: sentence,
    description: `${replay.seats.length} Spieler, Blinds ${replay.sb} / ${replay.bb}, ${fmtSigned(netOf(replay))} Chips. Schau dir die Hand am Tisch an.`,
    image: `/hand/${id}/bild.png`,
  } : null);
}
