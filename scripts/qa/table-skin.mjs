/**
 * Table skins: the same hand on the house table and on every skin of the shelf. Nothing on the table moves by a pixel, a picture
 * that does not load leaves the house table, and a table skin worn in the Atelier is preselected in "Tisch erstellen",
 * shown on the lobby table and handed to the server, for a private and for a public table.
 *   node scripts/qa/table-skin.mjs <WxH,...> [tag]
 */
import { launch, openPage, MockRoom, BASE, raiseThenFold, settle, shot, openView } from './harness.mjs';

const sizes = (process.argv[2] ?? '393x852,844x390,1440x900').split(',').map((s) => s.split('x').map(Number));
const tag = process.argv[3] ?? 'table-skin';
const GREEN = 'table_heritage_green';
const SKINS = [GREEN, 'table_heritage_bordeaux'];
const pictureOf = (skin) => skin.replaceAll('_', '-');
const PICTURES = '.kyoto-table-img, .m-table-piece';
const fails = [];
const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) fails.push(text); };

/** Place and size of everything on and around the table (the breathing light at the stool whose turn it is aside). */
const places = () => [...document.querySelectorAll('.kyoto-stage *')].filter((e) => (!e.closest('svg') || e.tagName === 'svg') && !e.closest('[class*=andon]')).map((e) => {
  const r = e.getBoundingClientRect();
  return [e.tagName, String(e.className?.baseVal ?? e.className).replace(' has-skin', ''), r.x, r.y, r.width, r.height].join(' ');
});
const pictures = (page) => page.locator(PICTURES).evaluateAll((all) => all.map((i) => ({ src: i.getAttribute('src'), loaded: i.complete && i.naturalWidth > 0 })));

const browser = await launch();
async function atTable(w, h, id) {
  const room = await new MockRoom({ seats: 6 }).init();
  const page = await openPage(browser, { w, h, dpr: 2 });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForSelector(PICTURES, { timeout: 15000 });
  await room.fill(0, 5);
  await room.seatHero(0, 'Hero');
  await room.start();
  await room.runTo(0, raiseThenFold(25));
  await settle(page, 1700);
  const wear = async (skin) => { room.patch = (st) => ({ ...st, config: { ...st.config, tableSkinId: skin } }); room.resend(); await settle(page, 1200); };
  return { page, wear, id };
}

async function sameHand(w, h) {
  const id = `${w}x${h}`;
  const { page, wear } = await atTable(w, h);
  await wear(undefined);
  const before = await page.evaluate(places);
  await shot(page, `${tag}/${id}-indigo`);
  for (const skin of SKINS) {
    const look = `${id} ${skin}`;
    await wear(skin);
    const after = await page.evaluate(places);
    await shot(page, `${tag}/${id}-${pictureOf(skin)}`);
    const moved = before.filter((p, i) => p !== after[i]);
    check(before.length > 60 && before.length === after.length && !moved.length, `${look} ${before.length} pieces stay where they are ${moved.slice(0, 3).join(' | ')}`);
    const pics = await pictures(page);
    check(pics.length > 0 && pics.every((p) => p.loaded && p.src.includes(pictureOf(skin))), `${look} shows the skin`);
  }
  check(page.errors.length === 0, `${id} no page errors ${page.errors.slice(0, 2)}`);
  await page.context().close();
}

async function brokenPicture(w, h) {
  const { page, wear } = await atTable(w, h);
  await wear('table_missing_picture');
  const house = async () => { const pics = await pictures(page); return pics.length > 0 && pics.every((p) => p.loaded && !p.src.includes('missing')); };
  for (let i = 0; i < 20 && !(await house()); i++) await settle(page, 250);
  check(await house(), `${w}x${h} a missing picture leaves the house table ${JSON.stringify(await pictures(page))}`);
  await page.context().close();
}

async function lobby(w, h) {
  const id = `${w}x${h}`;
  const page = await openPage(browser, { w, h, dpr: 2 });
  const rules = [];
  await page.route('**/api/account/me', (r) => r.fulfill({ json: { account: null, providers: [] } }));
  await page.route('**/parties/main/CLUB-*', (r) => {
    if (r.request().method() === 'POST') rules.push(r.request().postDataJSON());
    return r.fulfill({ json: { configured: true, seatsTaken: 0 } });
  });
  await page.goto(`${BASE}/`);
  await settle(page, 1300);
  const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  const hit = async (qa) => { const l = page.locator(`[data-qa="${qa}"]`); await l.scrollIntoViewIfNeeded(); await (touch ? l.tap() : l.click()); await settle(page, 700); };
  const stage = () => page.locator('.lc-table-img').getAttribute('src');

  await hit('mode-shop');
  await page.locator('[data-qa="equip-tableSkin-default"]').evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await settle(page, 400);
  await shot(page, `${tag}/${id}-atelier`);
  check((await page.locator('[data-qa^="equip-tableSkin-"]').count()) === SKINS.length + 1, `${id} the shelf holds the finished tables`);
  await hit(`equip-tableSkin-${GREEN}`);
  await shot(page, `${tag}/${id}-tryon`);
  await hit('tryon-wear');
  check(/Getragen/.test(await page.locator(`[data-qa="equip-tableSkin-${GREEN}"]`).textContent()), `${id} worn`);

  await openView(page, 'casual');
  await settle(page, 700);
  check(!(await stage()).includes(pictureOf(GREEN)), `${id} the lobby keeps the house table until a table is made`);
  await hit('casual-create-open');
  check((await page.locator(`[data-qa="skin-${GREEN}"]`).getAttribute('aria-checked')) === 'true' && (await stage()).includes(pictureOf(GREEN)), `${id} preselected and on the lobby table`);
  await shot(page, `${tag}/${id}-create`);
  const cut = await page.locator('[data-qa^="skin-"]').evaluateAll((all) => all.filter((b) => {
    const text = document.createRange();
    text.selectNodeContents(b);
    const [t, r] = [text.getBoundingClientRect(), b.getBoundingClientRect()];
    return t.left < r.left || t.right > r.right;
  }).map((b) => b.textContent));
  check(cut.length === 0, `${id} every table name fits its place ${cut}`);
  await hit('casual-create');
  await hit('setup-back');
  await hit('access-public');
  await shot(page, `${tag}/${id}-create-public`);
  await hit('casual-create');
  await hit('setup-back');
  await hit('skin-table_kyoto_indigo');
  check(!(await stage()).includes(pictureOf(GREEN)), `${id} another choice for one table shows at once`);
  await hit('casual-create');
  check(JSON.stringify(rules.map((r) => [r.visibility, r.tableSkinId ?? null])) === JSON.stringify([['private', GREEN], ['public', GREEN], ['public', null]]), `${id} the server gets ${JSON.stringify(rules.map((r) => [r.visibility, r.tableSkinId]))}`);
  check(page.errors.length === 0, `${id} lobby no page errors ${page.errors.slice(0, 2)}`);
  await page.context().close();
}

await Promise.all(sizes.map(async ([w, h]) => { await sameHand(w, h); await brokenPicture(w, h); await lobby(w, h); }));
await browser.close();
console.log(fails.length ? `${fails.length} problems` : 'all good');
process.exit(fails.length ? 1 : 0);
