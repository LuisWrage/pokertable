/**
 * The classic faces are the four-colour ones with other ink: diamonds take the red of the hearts, clubs the black of
 * the spades. Writes public/assets/cards/classic/ (hearts and spades look the same in both, so they exist once).
 *   node scripts/build-classic-faces.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CARDS = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/assets/cards');
const INKS = /id="k_ink_\w+"[\s\S]*?stop-color="(#\w+)"[\s\S]*?stop-color="(#\w+)"/;
const read = (code) => fs.readFileSync(path.join(CARDS, '4color', `${code}.svg`), 'utf8');

fs.mkdirSync(path.join(CARDS, 'classic'), { recursive: true });
for (const [suit, like] of [['D', 'H'], ['C', 'S']]) {
  const [, top, bottom] = INKS.exec(read(`A${like}`));
  for (const rank of 'AKQJT98765432') {
    const face = read(`${rank}${suit}`);
    const [, oldTop, oldBottom] = INKS.exec(face);
    fs.writeFileSync(path.join(CARDS, 'classic', `${rank}${suit}.svg`), face.replaceAll(oldTop, top).replaceAll(oldBottom, bottom));
  }
}
