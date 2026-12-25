/**
 * What a chat shows for a link to this site. The page is the same file for every address, so the lines a chat reads are
 * put in on the way out:
 *   GET /room/<code>          -> the page, with who invites, the blinds and the free seats
 *   GET /heute                -> the page, with the question of the hand of the day
 *   GET /abend/<id>           -> the page, with who plans the evening, when and who comes
 *   GET /hand/<id>            -> the page, with the sentence of the hand and its picture
 *   GET /hand/<id>/bild.png   -> the picture
 */
import type { D1Like } from '../party/persistence/ingest';
import type { RoomInfo } from '../party/table/options';
import { netOf } from '../shared/replay/handMoment';
import { EVENING_ID } from '../shared/evening/types';
import { HAND_ID } from '../shared/replay/sharedHand';
import { splitInviteCode } from '../shared/utils/tableCodes';
import { fmtSigned } from '../shared/utils/format';
import { EveningBook } from './evenings';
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

const startsAt = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

export async function eveningPage(request: Request, url: URL, assets: SiteFiles, db: D1Like | undefined): Promise<Response> {
  const id = url.pathname.split('/')[2];
  const evening = db && EVENING_ID.test(id) && request.method === 'GET'
    ? await new EveningBook(db).get(id, null).catch((err: unknown) => (logFailure('evening_preview_failed', err), null)) : null;
  return page(request, assets, evening && {
    title: evening.cancelled ? 'Der Pokerabend ist abgesagt' : `Pokerabend mit ${evening.host}`,
    description: `${startsAt.format(evening.startMs)} Uhr, Blinds ${evening.sb} / ${evening.bb}, ${evening.coming.length} von ${evening.seats} Plätzen vergeben. Sag zu oder ab.`,
    image: '/og-share.jpg',
  });
}

export const dailyPage = (request: Request, assets: SiteFiles): Promise<Response> => page(request, assets, {
  title: 'Hand des Tages: Was machst du?',
  description: 'Eine Situation, eine richtige Antwort, jeden Tag neu. Entscheide und sieh nach, wie deine Freunde lagen.',
  image: '/og-share.jpg',
});

/** Nobody waits longer for the table than this: the page itself does not need the answer. */
const TABLE_ANSWERS_MS = 700;

function invitation({ host, smallBlind, bigBlind, maxSeats, seatsTaken, tournament }: RoomInfo): Preview {
  const free = maxSeats - seatsTaken;
  if (tournament) {
    return {
      title: host ? `${host} lädt dich zum Pokerturnier ein` : 'Du bist zum Pokerturnier eingeladen',
      description: tournament === 'begun' ? 'Das Turnier läuft schon. Link öffnen und zuschauen.' : `${free > 0 ? `${free} von ${maxSeats} Plätzen frei` : 'Gerade voll besetzt'}. Die Blinds steigen, wer übrig bleibt, gewinnt.`,
      image: '/og-share.jpg',
    };
  }
  return {
    title: host ? `${host} lädt dich an den Pokertisch ein` : 'Du bist an den Pokertisch eingeladen',
    description: `Blinds ${smallBlind} / ${bigBlind}, ${free > 0 ? `${free} von ${maxSeats} Plätzen frei` : 'gerade voll besetzt'}. Link öffnen, Platz nehmen, spielen.`,
    image: '/og-share.jpg',
  };
}

/** `ask`: what the table says about itself. Only tables players opened are asked. */
export async function roomPage(request: Request, url: URL, assets: SiteFiles, ask: (code: string) => Promise<RoomInfo>): Promise<Response> {
  const { roomCode } = splitInviteCode(url.pathname.split('/')[2]?.toUpperCase() ?? '');
  if (request.method !== 'GET' || !/^CLUB-[A-Z0-9]{5}$/.test(roomCode)) return page(request, assets, null);
  const late = new Promise<null>((done) => setTimeout(done, TABLE_ANSWERS_MS, null));
  const info = await Promise.race([ask(roomCode), late]).catch((err: unknown) => (logFailure('room_preview_failed', err), null));
  return page(request, assets, info?.configured ? invitation(info) : null);
}
