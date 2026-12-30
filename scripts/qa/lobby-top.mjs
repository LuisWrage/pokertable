/**
 * The top line of the lobby with everything in it (long name, large numbers, friends, account): nothing runs over the
 * edge or into its neighbour, every number carries its unit in sight or as a picture, and a player reads their name or,
 * as a guest, the way in, at any size.
 *   node scripts/qa/lobby-top.mjs
 */
import { launch, BASE } from './harness.mjs';
import { FRIENDS, mockSocial, NOBODY, SIGNED_IN } from './social-mock.mjs';

const NAME = 'Maximilian-Alexa';
const GUEST = { account: null, providers: ['google', 'discord'] };
const PEOPLE = [
  { who: 'rich', account: { ...SIGNED_IN, account: { ...SIGNED_IN.account, name: NAME } }, displayName: NAME, bankroll: 1250000, rp: 1340 },
  { who: 'usual', account: { ...SIGNED_IN, account: { ...SIGNED_IN.account, name: 'Jonas_84' } }, displayName: 'Jonas_84', bankroll: 10000, rp: 96 },
  { who: 'guest', account: GUEST, displayName: NAME, bankroll: 10000, rp: 0 },
  { who: 'guest without a name', account: GUEST, displayName: '', bankroll: 10000, rp: 0 },
];
const SIZES = [
  ...[320, 360, 375, 393, 430, 600, 768, 844, 901, 932, 1024, 1100, 1180, 1280, 1366, 1440, 1920, 2560].map((w) => [w, 800]),
  [667, 375], [740, 360], [844, 390], [932, 430],
];
const AIR = 8;

const browser = await launch();
const measure = async ({ who, account, ...profile }) => {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 800 } })).newPage();
  await mockSocial(page, { state: { ...NOBODY, friends: FRIENDS, requests: [{ id: 'r', name: 'Paul_H', rp: 1, league: 'bronze' }] }, account });
  await page.addInitScript((saved) => localStorage.setItem('kyoto_competitive_profile_v1', JSON.stringify(saved)), { playerId: 'qa', sessionsPlayed: 21, handsPlayed: 612, netBbTotal: 88.5, ...profile });
  await page.goto(BASE);
  await page.locator('[data-qa="friends-open"]').waitFor();
  await page.evaluate(() => document.fonts.ready);
  const lines = [];
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(80);
    const boxes = await page.evaluate(() =>
      ['.lc-brand > *', '.lc-nav-item', '.lc-status > *', '.lc-profile > *', '.lc-bankroll > *'].flatMap((s) =>
        [...document.querySelectorAll(s)].map((e) => {
          const { left, right, top, bottom, width: w } = e.getBoundingClientRect();
          return { what: e.dataset.qa ?? e.getAttribute('class'), of: s, left, right, top, bottom, w };
        })).filter((b) => b.w > 1));
    const wrong = boxes.filter((b) => b.left < AIR || b.right > width - AIR).map((b) => `${b.what} runs over the edge`);
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
      if (a.of === b.of && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) wrong.push(`${a.what} touches ${b.what}`);
    }));
    const bare = await page.evaluate(() => [...document.querySelectorAll('.lc-status .lc-qty')].filter((q) => q.getBoundingClientRect().width && ![...q.querySelectorAll('img, .lc-qty-unit')].some((u) => u.getBoundingClientRect().width > 8)).map((q) => q.className));
    wrong.push(...bare.map((q) => `${q} stands without its unit`));
    const name = Math.round(boxes.find((b) => b.what === 'name')?.w ?? 0);
    const way = boxes.some((b) => b.what === 'lc-profile-way');
    if (account === GUEST ? !way : name < 32) wrong.push(account === GUEST ? 'no way in for a guest' : 'the name is gone');
    lines.push({ ok: !wrong.length, text: `${who}, ${width}x${height}: name ${name} px wide ${wrong.join(', ')}` });
  }
  return lines;
};
const lines = (await Promise.all(PEOPLE.map(measure))).flat();
for (const { ok, text } of lines) console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`);
await browser.close();
process.exit(lines.every((l) => l.ok) ? 0 : 1);
