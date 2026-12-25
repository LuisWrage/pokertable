/**
 * The picture a chat shows for a shared hand: the board over the cards of the one who shared it, on the felt. The pieces
 * share one palette (scripts/build-hand-preview.mjs), so putting them together only copies bytes, and the picture is a
 * PNG with that palette.
 */
import { BIG, HEIGHT, SMALL, WIDTH } from '../shared/replay/handPreview';
import type { HandReplay } from '../shared/replay/handReplay';

const NOTHING = 255;
const PALETTE_BYTES = 256 * 3;
const GAP = 16;

type LoadPiece = (name: string) => Promise<ReadableStream<Uint8Array>>;

const through = async (bytes: ReadableStream<Uint8Array>, by: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(await new Response(bytes.pipeThrough(by as unknown as TransformStream<Uint8Array, Uint8Array>)).arrayBuffer());

export async function handPicture(replay: HandReplay, load: LoadPiece): Promise<Uint8Array<ArrayBuffer>> {
  const own = replay.seats.find((s) => s.seat === 0)?.cards ?? [null, null];
  const board = replay.board;
  const piece = async (name: string) => through(await load(name), new DecompressionStream('deflate'));
  const names = [...new Set([...board, ...own.map((c) => c ?? 'back')])];
  const [base, ...cards] = await Promise.all(['base', ...names].map(piece));
  const pieces = new Map(names.map((name, i) => [name, cards[i]]));
  const picture = base.slice(PALETTE_BYTES);

  const lay = (name: string, { width, height }: typeof SMALL, left: number, top: number) => {
    const from = pieces.get(name)!.subarray(...(width === SMALL.width ? [0, width * height] : [SMALL.width * SMALL.height]) as [number, number?]);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const colour = from[y * width + x];
        if (colour !== NOTHING) picture[(top + y) * WIDTH + left + x] = colour;
      }
    }
  };
  const row = (list: string[], size: typeof SMALL, top: number) => {
    const left = Math.round((WIDTH - list.length * size.width - (list.length - 1) * GAP) / 2);
    list.forEach((name, i) => lay(name, size, left + i * (size.width + GAP), top));
  };
  const free = HEIGHT - BIG.height - (board.length ? SMALL.height + 2 * GAP : 0);
  if (board.length) row(board, SMALL, Math.round(free / 2));
  row(own.map((c) => c ?? 'back'), BIG, HEIGHT - BIG.height - Math.round(free / 2));
  return png(base.subarray(0, PALETTE_BYTES), picture);
}

async function png(palette: Uint8Array, picture: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const lines = new Uint8Array(HEIGHT * (WIDTH + 1));
  for (let y = 0; y < HEIGHT; y++) lines.set(picture.subarray(y * WIDTH, (y + 1) * WIDTH), y * (WIDTH + 1) + 1);
  const packed = await through(new Response(lines).body!, new CompressionStream('deflate'));
  const head = new Uint8Array(13);
  const view = new DataView(head.buffer);
  view.setUint32(0, WIDTH);
  view.setUint32(4, HEIGHT);
  head.set([8, 3], 8); // eight bits a dot, numbers of a palette
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('PLTE', palette), chunk('IDAT', packed), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => (out.set(p, at), at + p.length), 0);
  return out;
}

function chunk(type: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(data.length + 12);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  view.setUint32(data.length + 8, crc32(out.subarray(4, data.length + 8)));
  return out;
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
