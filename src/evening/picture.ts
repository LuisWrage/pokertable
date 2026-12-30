/** The evening as one upright picture for a chat, drawn in the browser: it never leaves the device by itself. */
import { site } from '#platform/server';
import { cardSrc } from '../components/common/game';
import type { CardCode } from '../../shared/types/protocol';
import { fmtSigned } from '../../shared/utils/format';
import type { SuitColors } from '../cosmetics/suitColors';
import type { Recap } from './recap';

const WIDTH = 1080;
const EDGE = 84;
const ROW = 92;
const CARD = { width: 150, height: 210, gap: 18 };
const SMALL = { width: 100, height: 140, gap: 14 };

async function cardPicture(code: CardCode, colors: SuitColors): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = cardSrc(code, colors);
  await img.decode();
  return img;
}

/** Breaks a sentence into lines that fit. */
function lines(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  for (const word of text.split(' ')) {
    const longer = out.length ? `${out.at(-1)} ${word}` : word;
    if (out.length && ctx.measureText(longer).width <= width) out[out.length - 1] = longer;
    else out.push(word);
  }
  return out;
}

export async function eveningPicture(recap: Recap, colors: SuitColors): Promise<Blob> {
  const css = getComputedStyle(document.documentElement);
  const token = (name: string) => css.getPropertyValue(name).trim();
  const words = (size: number, weight: number) => `${weight} ${size}px ${token('--font-ui')}`;
  const numbers = (size: number) => `600 ${size}px ${token('--font-figure')}`;
  const ink = { bright: token('--washi-bright'), quiet: token('--ink-muted'), text: token('--washi-ivory'), win: token('--signal-win-soft') };
  const [best, bluff] = await Promise.all([recap.best, recap.bluff].map((told) => Promise.all((told?.cards ?? []).map((c) => cardPicture(c, colors)))));
  await Promise.all([words(40, 400), words(40, 600), words(64, 700), numbers(40)].map((font) => document.fonts.load(font, 'a0')));

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  /** Goes through the picture from top to bottom; without `paint` it only measures. */
  const draw = (paint: boolean): number => {
    let y = 110;
    const say = (text: string, font: string, fill: string, height: number) => {
      ctx.font = font;
      for (const line of lines(ctx, text, WIDTH - 2 * EDGE)) {
        ctx.fillStyle = fill;
        if (paint) ctx.fillText(line, EDGE, y);
        y += height;
      }
    };
    const cards = (list: HTMLImageElement[], size: typeof CARD) => {
      if (!list.length) return;
      if (paint) list.forEach((img, i) => ctx.drawImage(img, EDGE + i * (size.width + size.gap), y, size.width, size.height));
      y += size.height + 62;
    };
    say(recap.when, words(36, 400), ink.quiet, 88);
    say(recap.title, words(64, 700), ink.bright, 78);
    y += 4;
    for (const row of recap.rows) {
      if (paint) {
        ctx.fillStyle = token('--line-strong');
        ctx.fillRect(EDGE, y - 40, WIDTH - 2 * EDGE, 2);
        ctx.font = numbers(38);
        ctx.fillStyle = ink.quiet;
        ctx.fillText(row.place === null ? '' : String(row.place), EDGE, y + 22);
        if (row.net !== null) {
          ctx.textAlign = 'right';
          ctx.fillStyle = row.net > 0 ? ink.win : ink.text;
          ctx.fillText(fmtSigned(row.net), WIDTH - EDGE, y + 22);
          ctx.textAlign = 'left';
        }
        ctx.font = words(42, 500);
        ctx.fillStyle = ink.text;
        ctx.fillText(row.name, EDGE + 64, y + 22);
      }
      y += ROW;
    }
    if (recap.best) {
      y += 44;
      say(recap.rows[0]?.net === null ? 'Hand des Turniers' : 'Hand des Abends', words(42, 600), ink.bright, 40);
      cards(best, CARD);
      if (!best.length) y += 24;
      say(recap.best.sentence, words(38, 400), ink.text, 52);
    }
    if (recap.bluff) {
      y += 32;
      cards(bluff, SMALL);
      say(recap.bluff.sentence, words(38, 400), ink.text, 52);
    }
    y += 48;
    say(new URL(site()).host, words(32, 400), ink.quiet, 40);
    return y + 20;
  };
  canvas.width = WIDTH;
  const height = draw(false);
  canvas.height = height;
  ctx.fillStyle = token('--vignette');
  ctx.fillRect(0, 0, WIDTH, height);
  draw(true);
  return new Promise((done, failed) => canvas.toBlob((blob) => (blob ? done(blob) : failed(new Error('no picture'))), 'image/png'));
}
