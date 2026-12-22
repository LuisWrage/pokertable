import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { CompetitiveSummary } from '../src/competitive/clientSession';
import {
  SUMMARY_BAR_END_MS,
  SUMMARY_BAR_START_MS,
  SUMMARY_COUNT_END_MS,
  SUMMARY_COUNT_START_MS,
  SUMMARY_REVEAL_MS,
  summaryCountNumber,
  summaryCountProgress,
  summaryCountText,
  summaryFinalFrame,
  summaryFrameAt,
  summaryRpText,
} from '../src/competitive/summaryProgression';
import { rankProgress } from '../src/competitive/tiers';
import CompetitiveSummaryModal from '../src/components/competitive/CompetitiveSummaryModal';

const summary = (over: Partial<CompetitiveSummary> = {}, settlement: Record<string, unknown> = {}): CompetitiveSummary =>
  ({
    settlement: {
      roomCode: 'COMP-BASALT-AAAAA',
      tierId: 'basalt',
      reason: 'leave',
      penaltyApplied: false,
      rpDelta: 46,
      rpDeduction: 0,
      escrowRp: 12,
      escrowForfeited: 0,
      commitmentFulfilled: true,
      netChips: 920,
      payoutChips: 2_420,
      buyInTotal: 1_500,
      activeHandsPlayed: 21,
      requiredActiveHands: 18,
      newLockDurationMs: 0,
      severity: 'none',
      ...settlement,
    },
    rpBefore: 0,
    rpAfter: 46,
    bankrollAfter: 5_920,
    lockedUntil: null,
    ...over,
  }) as CompetitiveSummary;

describe('summary progression: four phases', () => {
  it('uses the specified timeline', () => {
    expect([SUMMARY_COUNT_START_MS, SUMMARY_COUNT_END_MS, SUMMARY_BAR_START_MS, SUMMARY_BAR_END_MS, SUMMARY_REVEAL_MS]).toEqual([260, 1_050, 520, 1_520, 1_540]);
  });

  it('phase 1 rests on the previous RP total and the previous progress line', () => {
    for (const t of [0, 120, 259]) {
      const f = summaryFrameAt(t, 120, 166);
      expect(f.phase).toBe('rest');
      expect(f.shownDelta).toBe(0);
      expect(f.barRp).toBe(120);
      expect(f.fraction).toBeCloseTo(rankProgress(120).fraction, 6);
      expect(f.counting).toBe(false);
      expect(f.revealNext).toBe(false);
    }
  });

  it('phase 2 counts the RP gain up from 0 and lands exactly on it', () => {
    let last = 0;
    for (let t = SUMMARY_COUNT_START_MS; t <= SUMMARY_COUNT_END_MS; t += 10) {
      const f = summaryFrameAt(t, 120, 166);
      expect(f.shownDelta).toBeGreaterThanOrEqual(last);
      expect(f.shownDelta).toBeLessThanOrEqual(46);
      last = f.shownDelta;
    }
    expect(summaryFrameAt(SUMMARY_COUNT_START_MS + 1, 120, 166).counting).toBe(true);
    expect(summaryFrameAt(700, 120, 166).phase).toBe('count');
    expect(summaryFrameAt(SUMMARY_COUNT_END_MS, 120, 166).shownDelta).toBe(46);
    expect(summaryFrameAt(SUMMARY_COUNT_END_MS, 120, 166).counting).toBe(false);
  });

  it('phase 3 grows the line from the old to the new progress, starting after the count began', () => {
    expect(summaryFrameAt(SUMMARY_BAR_START_MS, 120, 166).barRp).toBe(120);
    let last = 120;
    for (let t = SUMMARY_BAR_START_MS; t <= SUMMARY_BAR_END_MS; t += 10) {
      const f = summaryFrameAt(t, 120, 166);
      expect(f.barRp).toBeGreaterThanOrEqual(last);
      last = f.barRp;
    }
    const end = summaryFrameAt(SUMMARY_BAR_END_MS, 120, 166);
    expect(end.barRp).toBe(166);
    expect(end.fraction).toBeCloseTo(rankProgress(166).fraction, 6);
    expect(summaryFrameAt(1_200, 120, 166).phase).toBe('bar');
  });

  it('phase 4 reveals "Noch X RP bis ..." only after the line has stopped', () => {
    for (const t of [0, 260, 1_050, 1_519, 1_520, 1_539]) {
      expect(summaryFrameAt(t, 120, 166).revealNext, `t=${t}`).toBe(false);
    }
    const reveal = summaryFrameAt(SUMMARY_REVEAL_MS, 120, 166);
    expect(reveal.revealNext).toBe(true);
    expect(reveal.phase).toBe('reveal');
    expect(reveal.done).toBe(true);
    expect(reveal.nextRank?.name).toBe('Silber');
    // The line stopped before the reveal.
    expect(summaryFrameAt(SUMMARY_BAR_END_MS, 120, 166).barRp).toBe(summaryFrameAt(SUMMARY_REVEAL_MS, 120, 166).barRp);
    expect(SUMMARY_REVEAL_MS).toBeGreaterThan(SUMMARY_BAR_END_MS);
  });

  it('a promotion fills the line, switches the emblem and restarts at 0 in the new league', () => {
    const frames = [];
    for (let t = SUMMARY_BAR_START_MS; t <= SUMMARY_BAR_END_MS; t += 4) frames.push(summaryFrameAt(t, 260, 340));
    const bronze = frames.filter((f) => f.rank.id === 'bronze');
    const silber = frames.filter((f) => f.rank.id === 'silber');
    expect(bronze.length).toBeGreaterThan(0);
    expect(silber.length).toBeGreaterThan(0);
    // No way back once promoted.
    expect(frames.findIndex((f) => f.rank.id === 'silber')).toBe(bronze.length);
    expect(bronze[bronze.length - 1]!.fraction).toBeGreaterThan(0.93);
    expect(silber[0]!.fraction).toBeLessThan(0.05);
    const end = summaryFinalFrame(260, 340);
    expect(end.rank.id).toBe('silber');
    expect(end.fraction).toBeCloseTo((340 - 300) / 500, 6);
    expect(end.nextRank?.name).toBe('Gold');
  });

  it('counts a loss down and keeps a 0 RP result quiet', () => {
    expect(summaryFrameAt(700, 100, 85).shownDelta).toBeLessThan(0);
    expect(summaryFinalFrame(100, 85).shownDelta).toBe(-15);
    expect(summaryFinalFrame(100, 85).barRp).toBe(85);
    const floor = summaryFrameAt(700, 0, 0);
    expect(floor.shownDelta).toBe(0);
    expect(floor.counting).toBe(false);
    expect(floor.barRp).toBe(0);
  });

  it('formats the RP change without a sign for nothing', () => {
    expect(summaryRpText(46)).toBe('+46 RP');
    expect(summaryRpText(-15)).toBe('−15 RP');
    expect(summaryRpText(0)).toBe('0 RP');
    expect(summaryRpText(1_240)).toBe('+1.240 RP');
    expect(summaryCountText(0, 46)).toBe('+0 RP');
    expect(summaryCountText(0, -15)).toBe('−0 RP');
    expect(summaryCountText(0, 0)).toBe('0 RP');
    expect(summaryCountText(46, 46)).toBe('+46 RP');
  });
});

describe('summary count without the unit', () => {
  it('gives the bare signed number for the mono figure', () => {
    expect(summaryCountNumber(0, 46)).toBe('+0');
    expect(summaryCountNumber(46, 46)).toBe('+46');
    expect(summaryCountNumber(0, -15)).toBe('−0');
    expect(summaryCountNumber(-15, -15)).toBe('−15');
    expect(summaryCountNumber(0, 0)).toBe('0');
    expect(summaryCountNumber(1_200, 1_200)).toBe('+1.200');
  });

  it('reports the progress of the count-up for the rising chip ticks', () => {
    expect(summaryCountProgress(0)).toBe(0);
    expect(summaryCountProgress(SUMMARY_COUNT_START_MS)).toBe(0);
    expect(summaryCountProgress((SUMMARY_COUNT_START_MS + SUMMARY_COUNT_END_MS) / 2)).toBeCloseTo(0.5, 6);
    expect(summaryCountProgress(SUMMARY_COUNT_END_MS + 500)).toBe(1);
  });
});

describe('Meister', () => {
  it('a place among the best 25 shows Meister, not Diamant', () => {
    expect(summaryFinalFrame(2700, 2730, 12).rank.id).toBe('meister');
    expect(summaryFinalFrame(2700, 2730, 40).rank.id).toBe('diamant');
    expect(summaryFrameAt(0, 2590, 2640, 12).rank.id).toBe('platin');
  });
});

describe('post-match screen', () => {
  const render = (s: CompetitiveSummary) => renderToStaticMarkup(createElement(CompetitiveSummaryModal, { summary: s, position: null, onClose: () => undefined }));
  const css = readFileSync(resolve('src/styles/lobbyCraft.css'), 'utf8');
  const section = css.slice(css.indexOf('= post-match screen'));
  const rule = (selector: string): string => {
    const at = section.indexOf(`\n${selector} {`);
    expect(at, selector).toBeGreaterThanOrEqual(0);
    return section.slice(at, section.indexOf('}', at));
  };

  it('opens on the previous standing: no "Noch X RP bis ..." yet', () => {
    const html = render(summary({ rpBefore: 120, rpAfter: 166 }));
    expect(html).toContain('data-phase="rest"');
    expect(html).not.toContain('data-qa="summary-next"');
    expect(html).not.toMatch(/Noch .* bis Silber/);
    expect(html).toMatch(/data-qa="summary-rp">\+0<\/span><span class="lc-result-rp-unit">RP</);
    expect(html).toContain('aria-label="+46 RP"');
    expect(html).toMatch(/data-qa="summary-total">120<\/span><span class="lc-qty-unit">RP</);
  });

  it('is one open column: context, 56px emblem, figure, line, strip, compact action', () => {
    const html = render(summary());
    expect(html).toContain('Tisch verlassen');
    expect(html).toContain('width="56" height="56"');
    expect(html).toContain('class="lc-cta lc-result-continue"');
    for (const old of ['kc-primary', 'kc-scorecard', 'kc-card', 'kc-modal-scrim', 'lc-result-glow', 'lc-result-rows', 'is-pulsing']) expect(html).not.toContain(old);
  });

  it('has no box, no frame, no glow and no full-width button', () => {
    const root = rule('.lc-result');
    for (const decl of ['position: fixed', 'inset: 0', 'background: rgba(9, 11, 15, 0.9)', 'display: flex', 'align-items: center', 'justify-content: center']) {
      expect(root).toContain(decl);
    }
    const column = rule('.lc-result-column');
    expect(column).toContain('max-width: 480px');
    expect(column).not.toMatch(/background|border|box-shadow/);
    expect(section).not.toMatch(/radial-gradient|#0F1218|box-shadow|blur\(/);
    const button = rule('.lc-result-continue');
    expect(button).toContain('min-width: 190px');
    expect(button).toContain('height: 44px');
    expect(button).toContain('margin-top: 36px');
    expect(section).not.toMatch(/\.lc-result-continue[^}]*width: 100%/);
  });

  it('sets the figure at 56px with a separate 16px unit and a sharp 4px line', () => {
    expect(rule('.lc-result-rp-value')).toMatch(/font-size: 56px;[\s\S]*font-weight: 700;[\s\S]*letter-spacing: -0\.04em/);
    expect(rule('.lc-result-rp-unit')).toMatch(/margin-left: 6px;[\s\S]*font-size: var\(--text-16\);[\s\S]*font-weight: 500/);
    expect(rule('.lc-result-rp.is-pos')).toContain('var(--signal-win)');
    expect(rule('.lc-result-rp.is-neg')).toContain('var(--signal-loss)');
    expect(rule('.lc-result-rp')).toContain('var(--ink-muted)');
    expect(rule('.lc-result-track')).toContain('height: 4px');
    expect(rule('.lc-result-league')).toContain('margin: 28px 0');
    expect(rule('.lc-result-next')).toContain('min-height: 24px');
  });

  it('shows the three figures side by side as a strip, not as a receipt table', () => {
    const html = render(summary({ bankrollAfter: 6_850 }, { netChips: 1_850, activeHandsPlayed: 34 }));
    for (const label of ['Netto-Chips', 'Bankroll', 'Pflicht-Hände']) expect(html).toContain(`<dt>${label}</dt>`);
    expect(html.split('<dt>').length - 1).toBe(3);
    expect(html).toContain('>+1.850<');
    expect(html).toContain('>6.850<');
    // "34/18": the two parts touch, no space and no spaced slash.
    expect(html).toMatch(/<span class="lc-num">34<\/span><span class="lc-num lc-result-hands-of">\/18<\/span>/);
    const strip = rule('.lc-result-strip');
    expect(strip).toContain('grid-template-columns: repeat(3, 1fr)');
    expect(rule('.lc-result-strip > div + div')).toContain('border-left: 1px solid var(--ivory-07)');
  });

  it('never puts a unit or a gap into a monospace figure', () => {
    const html = render(summary({ rpBefore: 120, rpAfter: 166 }));
    const mono = [...html.matchAll(/<span class="lc-num[^"]*"[^>]*>([^<]*)<\/span>/g)].map((m) => m[1] ?? '');
    expect(mono.length).toBeGreaterThan(3);
    for (const t of mono) expect(t, t).not.toMatch(/RP|Chips|\s/);
  });

  it('shows a consistent 0 RP when the floor swallowed the penalty', () => {
    const html = render(
      summary(
        { rpBefore: 0, rpAfter: 0, bankrollAfter: 4_700 },
        { penaltyApplied: true, rpDelta: -15, rpDeduction: 15, escrowRp: 0, commitmentFulfilled: false, netChips: -300, activeHandsPlayed: 4 },
      ),
    );
    expect(html).toContain('aria-label="0 RP"');
    expect(html).toContain('Untergrenze erreicht · Strafe −15 RP');
    expect(html).toContain('Vorzeitiger Abbruch');
    // The big number never shows the deduction that did not land.
    expect(html).toMatch(/class="lc-result-rp is-zero"[^>]*><span[^>]*data-qa="summary-rp">0<\/span>/);
  });
});
