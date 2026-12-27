/**
 * Pieces of the picture a chat shows for a shared hand (worker/handPicture.ts puts them together):
 *   node scripts/build-hand-preview.mjs
 * Everything is one 256-colour palette, so the server only copies bytes: public/assets/preview/base.bin holds the palette
 * and the felt, <card>.bin the card in both sizes and back.bin the card back. All of them are zlib streams.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import sharp from 'sharp';
import { BIG, HEIGHT, SMALL, WIDTH } from '../shared/replay/handPreview.ts';

const OUT = 'public/assets/preview';
const CARDS = [...'AKQJT98765432'].flatMap((rank) => [...'SHDC'].map((suit) => rank + suit));
const names = [...CARDS, 'back'];

const table = await sharp('public/assets/raster/table-topdown.webp').metadata();
// The middle of the table, felt and a little of the rail.
const crop = { width: Math.round(table.width * 0.8), height: Math.round((table.width * 0.8 * HEIGHT) / WIDTH) };
const GROUND = '#1D5752';
// The cloth grows calmer towards the edge, so the cards stand out in a small chat bubble.
const shade = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}"><defs><radialGradient id="g" cx="50%" cy="50%" r="72%"><stop offset="0.35" stop-color="#141A38" stop-opacity="0"/><stop offset="1" stop-color="#141A38" stop-opacity="0.24"/></radialGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`);
const base = await sharp('public/assets/raster/table-topdown.webp')
  .extract({ left: Math.round((table.width - crop.width) / 2), top: Math.max(0, Math.round((table.height - crop.height) / 2)), width: crop.width, height: Math.min(crop.height, table.height) })
  .resize(WIDTH, HEIGHT, { fit: 'cover' }).flatten({ background: GROUND }).composite([{ input: shade }]).removeAlpha().raw().toBuffer();
const feltAt = ((HEIGHT / 2) * WIDTH + WIDTH / 2) * 3;
const felt = { r: base[feltAt], g: base[feltAt + 1], b: base[feltAt + 2] };

/** A card on felt; where the card is not, the picture stays as it is (alpha of the original below one half). */
async function card(name, { width, height }) {
  const file = name === 'back' ? 'public/assets/cards/card-back.svg' : `public/assets/cards/4color/${name}.svg`;
  const drawn = sharp(readFileSync(file), { density: 400 }).resize(width, height, { fit: 'fill' });
  const alpha = await drawn.clone().ensureAlpha().extractChannel('alpha').raw().toBuffer();
  return { rgb: await drawn.flatten({ background: felt }).removeAlpha().raw().toBuffer(), alpha };
}
const cards = await Promise.all(names.flatMap((name) => [SMALL, BIG].map((size) => card(name, size))));

// One palette for all: the felt and every card in one tall picture, 255 colours; the last number means "nothing here".
const all = Buffer.concat([base, ...cards.map((c) => c.rgb)]);
const rows = Math.ceil(all.length / 3 / WIDTH);
const sheet = Buffer.concat([all, Buffer.alloc(rows * WIDTH * 3 - all.length)]);
const { data } = await sharp(await sharp(sheet, { raw: { width: WIDTH, height: rows, channels: 3 } }).png({ palette: true, colours: 255, dither: 0.35, effort: 10 }).toBuffer())
  .removeAlpha().raw().toBuffer({ resolveWithObject: true });
const NOTHING = 255;
const seen = new Map();
const colourAt = (i) => (data[i * 3] << 16) | (data[i * 3 + 1] << 8) | data[i * 3 + 2];
const dots = all.length / 3;
for (let i = 0; i < dots; i++) seen.set(colourAt(i), (seen.get(colourAt(i)) ?? 0) + 1);
// The library may hand out one colour more than it was asked for: the rarest ones take the number of their nearest neighbour.
const byUse = [...seen].sort((x, y) => y[1] - x[1]).map(([colour]) => colour);
const kept = byUse.slice(0, NOTHING);
const palette = new Map(kept.map((colour, n) => [colour, n]));
const far = (x, y) => [16, 8, 0].reduce((sum, s) => sum + (((x >> s) & 255) - ((y >> s) & 255)) ** 2, 0);
const nearest = (colour) => kept.reduce((best, k) => (far(colour, k) < far(colour, best) ? k : best));
for (const colour of byUse.slice(NOTHING)) palette.set(colour, palette.get(nearest(colour)));
const numbers = new Uint8Array(dots);
for (let i = 0; i < dots; i++) numbers[i] = palette.get(colourAt(i));
const colours = new Uint8Array(256 * 3);
for (const [n, c] of kept.entries()) colours.set([c >> 16, (c >> 8) & 255, c & 255], n * 3);

mkdirSync(OUT, { recursive: true });
let total = 0;
const write = (name, bytes) => {
  const packed = deflateSync(bytes, { level: 9 });
  total += packed.length;
  writeFileSync(`${OUT}/${name}.bin`, packed);
};
write('base', Buffer.concat([colours, numbers.subarray(0, WIDTH * HEIGHT)]));
let at = WIDTH * HEIGHT;
names.forEach((name, i) => {
  const sizes = [cards[i * 2], cards[i * 2 + 1]].map(({ alpha }) => {
    const piece = numbers.slice(at, at + alpha.length);
    at += alpha.length;
    return piece.map((n, k) => (alpha[k] < 128 ? NOTHING : n));
  });
  write(name, Buffer.concat(sizes));
});
console.log(`${names.length + 1} files, ${Math.round(total / 1024)} kB, ${kept.length} colours`);
