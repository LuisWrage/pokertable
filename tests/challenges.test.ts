import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HANDBOOK, MILESTONES, rpOf, stageRp, standingOf, type Line } from '../shared/challenges/handbook';
import { EMPTY_PROGRESS, progressView } from '../shared/challenges/seasonProgress';
import { TASK_RP, TASKS } from '../shared/challenges/tasks';
import ChallengesView from '../src/components/challenges/ChallengesView';
import { LOBBY_VIEWS } from '../src/components/lobby/lobbyState';
import LobbyTopBar from '../src/components/lobby/LobbyTopBar';
import { getRank } from '../shared/competitive/tiers';
import { evaluateHand } from '../shared/engine/pokerEngine';
import { germanHandLabel } from '../shared/utils/handNames';
import { fmtTimeLeft } from '../shared/utils/format';

const pair = HANDBOOK.find((l) => l.id === 'pair')!;

describe('Handbuch', () => {
  it('counts every stage from 0 again', () => {
    expect(standingOf(pair, 0)).toMatchObject({ full: 0, count: 0, goal: 1, nextRp: 1, earnedRp: 0, done: false });
    expect(standingOf(pair, 1)).toMatchObject({ full: 1, count: 0, goal: 5, nextRp: 2, earnedRp: 1 });
    expect(standingOf(pair, 31)).toMatchObject({ full: 3, count: 15, goal: 30, nextRp: 5, earnedRp: 6 });
  });

  it('ends full and stays full', () => {
    const end = { full: 5, count: 50, goal: 50, nextRp: 0, earnedRp: 18, done: true };
    expect(standingOf(pair, 96)).toEqual(end);
    expect(standingOf(pair, 900)).toEqual(end);
  });

  it('pays every stage by its rarity', () => {
    for (const line of HANDBOOK) {
      expect(line.rp).toHaveLength(line.stages.length);
      line.stages.forEach((wins, i) => expect(Math.abs(stageRp(line.oneIn!, wins) - line.rp[i]), `${line.name} ${wins}`).toBeLessThanOrEqual(1));
    }
  });

  it('shows cards that are the named hand, with the word the table uses', () => {
    for (const line of HANDBOOK) expect(germanHandLabel(evaluateHand([...line.cards!]).name)).toBe(line.name);
  });

  it('never carries a player past Silber alone', () => {
    const all = (lines: readonly Line[]) => rpOf(lines, {}).total;
    expect(all(HANDBOOK)).toBe(241);
    expect(all(HANDBOOK) + all(MILESTONES)).toBeLessThan(getRank('gold').minRp);
  });
});

describe('challenges of the day and the week', () => {
  it('have their own id and an RP value', () => {
    expect(new Set(TASKS.map((t) => t.id)).size).toBe(TASKS.length);
    for (const t of TASKS) expect(TASK_RP[t.kind]).toBeGreaterThan(0);
  });

  it('say how long they still run', () => {
    expect(fmtTimeLeft(9 * 3_600_000)).toBe('9 Stunden');
    expect(fmtTimeLeft(86_400_000)).toBe('1 Tag');
    expect(fmtTimeLeft(30_000)).toBe('1 Minute');
  });
});

describe('a line on the Challenges page', () => {
  const row = (id: string, wins: number) => {
    const progress = progressView({ ...EMPTY_PROGRESS, lines: { [id]: wins } }, 0, 'S1', Date.now());
    const html = renderToStaticMarkup(createElement(ChallengesView, { progress, rp: 0, position: null, onSignIn: null }));
    return html.split('data-qa="').find((part) => part.startsWith(`line-${id}"`))!;
  };
  it('has a bar that stands where the count stands, also after a full stage', () => {
    expect(row('fullHouse', 1)).toMatch(/Stufe 2 von 4.*width:0%.*lc-goal-count/);
    expect(row('pair', 21)).toMatch(/Stufe 4 von 5.*width:16\.6.*lc-goal-count/);
  });
  it('has neither bar nor count while one win is enough or when it is finished', () => {
    expect(row('fullHouse', 0)).toContain('Stufe 1 von 4');
    expect(row('fullHouse', 0)).not.toMatch(/lc-goal-bar|lc-goal-count/);
    expect(row('fullHouse', 19)).toContain('Geschafft');
    expect(row('fullHouse', 19)).not.toMatch(/lc-goal-bar|lc-goal-count/);
  });
  it('is ticked off once every stage is full, not before', () => {
    expect(row('quads', 3)).toContain('lc-done-mark');
    expect(row('bluff', 4)).toContain('lc-done-mark');
    expect(row('quads', 1)).not.toContain('lc-done-mark');
    expect(row('bluff', 1)).not.toContain('lc-done-mark');
  });
  it('names no stage when there is only one', () => {
    expect(row('royalFlush', 0)).not.toContain('Stufe');
  });
});

describe('Competitive without an account', () => {
  const nav = (lockedView: 'competitive' | null) =>
    renderToStaticMarkup(
      createElement(LobbyTopBar, { view: 'casual', onNavigate: () => undefined, bankroll: 0, rank: getRank('bronze'), rp: 0, name: 'Luis', nav: LOBBY_VIEWS, lockedView }),
    );
  it('is greyed out with a lock and still opens', () => {
    expect(nav('competitive')).toMatch(/lc-nav-item is-locked"[^>]*data-qa="mode-competitive"/);
    expect(nav('competitive')).not.toMatch(/disabled/);
    expect(nav(null)).not.toContain('is-locked');
  });
});
