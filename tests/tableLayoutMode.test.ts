import { describe, expect, it } from 'vitest';
import { CONSOLE, FLAT_MAX_HEIGHT, PORTRAIT_MAX_WIDTH, desktopConsoleFits, tableLayoutMode } from '../src/utils/tableLayoutMode';
import { dealPlayed, markDealPlayed, resetDealLedger } from '../src/utils/dealLedger';

const mode = (width: number, height: number, coarse = true, seats = 9) => tableLayoutMode({ width, height, coarse }, seats);

describe('table layout mode from width and height', () => {
  it('upright phones get the portrait table', () => {
    for (const [w, h] of [[393, 852], [402, 874], [430, 932], [440, 956], [375, 667], [390, 844], [360, 740], [360, 800], [412, 915], [393, 700], [402, 724]]) {
      expect(mode(w, h), `${w}x${h}`).toBe('portrait');
    }
  });

  it('phones on their side get the docked action column', () => {
    for (const [w, h] of [[852, 393], [874, 402], [932, 430], [956, 440], [667, 375], [844, 390], [740, 360], [800, 360], [915, 412], [852, 320]]) {
      expect(mode(w, h), `${w}x${h}`).toBe('landscape');
    }
  });

  it('there is no jump between 679, 680 and 681 px width at 390 px height', () => {
    const modes = [679, 680, 681, 690, 720, 768, 812, 844].map((w) => mode(w, 390));
    expect(new Set(modes)).toEqual(new Set(['landscape']));
    expect(mode(680, 390, false)).toBe(mode(681, 390, false));
  });

  it('the pointer alone never decides in the phone range', () => {
    expect(mode(393, 852, false)).toBe('portrait');
    expect(mode(852, 393, false)).toBe('landscape');
    expect(PORTRAIT_MAX_WIDTH).toBe(680);
    expect(FLAT_MAX_HEIGHT).toBeGreaterThanOrEqual(440);
  });

  it('an upright window in the tablet range gets the upright table for touch and mouse (no small oval between empty areas)', () => {
    expect(mode(768, 1024, true)).toBe('portrait');
    expect(mode(768, 1024, false)).toBe('portrait');
    expect(mode(820, 1180, false)).toBe('portrait');
    // Nearly square or wide mouse windows keep the 16:9 table.
    expect(mode(900, 1000, false)).not.toBe('portrait');
    expect(mode(1000, 1300, false)).not.toBe('portrait');
    expect(mode(1024, 768, false)).not.toBe('portrait');
  });

  it('a touch tablet on its side gets the docked column with finger-sized targets, never the mouse console', () => {
    expect(mode(1024, 768, true, 6)).toBe('column');
    expect(mode(1366, 1024, true, 6)).toBe('column');
    expect(mode(1024, 768, false, 6)).toBe('desktop');
  });

  it('the desktop reference keeps its floating console: 6 seats at 1366 x 768 and larger', () => {
    for (const [w, h] of [[1366, 768], [1440, 900], [1920, 1080]]) {
      expect(desktopConsoleFits(w, h, 6), `6-max ${w}x${h}`).toBe(true);
      expect(mode(w, h, false, 6)).toBe('desktop');
    }
  });

  it('the console follows the window and takes a second line below 1256 px', () => {
    expect([700, 1255, 1256, 2560].map((w) => Math.round(CONSOLE.w(w)))).toEqual([376, 540, 540, 680]);
    expect([1255, 1256].map((w) => CONSOLE.w(w) < CONSOLE.oneLine)).toEqual([true, false]);
  });

  it('the console gives way to the docked column only where it would lie on a seat', () => {
    // 8 and 9 seats: the lower right stool stands where the console is.
    expect(desktopConsoleFits(1280, 720, 9)).toBe(false);
    for (const n of [8, 9]) expect(mode(1280, 720, false, n)).toBe('column');
    expect(mode(1366, 768, false, 9)).toBe('column');
    // Up to 7 seats the bar passes below that stool; a larger window has room for 9.
    for (let n = 2; n <= 7; n++) expect(mode(1280, 720, false, n)).toBe('desktop');
    for (let n = 2; n <= 8; n++) expect(mode(1366, 768, false, n)).toBe('desktop');
    expect(mode(1440, 900, false, 9)).toBe('desktop');
    // A stool is round: at 1920 x 1080 the 9-handed table passes the console corner diagonally and keeps it.
    expect(mode(1920, 1080, false, 9)).toBe('desktop');
    expect(mode(2560, 1440, false, 9)).toBe('desktop');
  });

  it('every reference size resolves to exactly one mode for every table size', () => {
    for (const [w, h] of [[1024, 768], [768, 1024], [1280, 720], [1366, 768], [1440, 900], [1920, 1080]]) {
      for (let n = 2; n <= 9; n++) expect(['portrait', 'landscape', 'column', 'desktop']).toContain(mode(w, h, false, n));
    }
  });
});

describe('deal ledger (cards are dealt once per page, also across layout changes)', () => {
  it('remembers a played deal and forgets nothing recent', () => {
    resetDealLedger();
    expect(dealPlayed('hole:h1:0:0')).toBe(false);
    markDealPlayed('hole:h1:0:0');
    markDealPlayed('hole:h1:0:0');
    expect(dealPlayed('hole:h1:0:0')).toBe(true);
    expect(dealPlayed('hole:h1:0:1')).toBe(false);
  });

  it('stays bounded over a long session and keeps the newest events', () => {
    resetDealLedger();
    for (let i = 0; i < 2000; i++) markDealPlayed(`board:h${i}:0:AS`);
    expect(dealPlayed('board:h1999:0:AS')).toBe(true);
    expect(dealPlayed('board:h0:0:AS')).toBe(false);
  });
});
