/**
 * The pages inside the app: builds them, looks whether they are whole and talk to the right server, and lays them into
 * the iOS project.
 *   node scripts/ios/pages.mjs live        what a player gets: the public site as the server
 *   node scripts/ios/pages.mjs simulator   for the test on the runner: its own server on localhost, never handed out
 */
import fs from 'node:fs';
import path from 'node:path';
import { fail, note, read, ROOT, run, started } from './tools.mjs';

export const LOCAL_SERVER = 'http://localhost:8787';
const PAGES = path.join(ROOT, 'dist-ios');
const PLIST = path.join(ROOT, 'ios/App/App/Info.plist');
const TEXT = /\.(?:html|js|css|json|svg|webmanifest)$/;
/** An address on somebody's own computer or network. */
const PRIVATE_ADDRESS = /(?:https?|wss?):\/\/(?:localhost|127\.|0\.0\.0\.0|10\.|192\.168\.|\[::1\])/;

/** The public site stands once, in vite.config.ts. */
export function publicSite(config = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8')) {
  const site = /^const SITE = '(https:\/\/[a-z0-9.-]+)';$/m.exec(config)?.[1];
  if (!site) throw new Error('vite.config.ts nennt keine Adresse der Seite (SITE).');
  return site;
}

/**
 * @param {string} folder
 * @param {string} server the only server these pages may talk to
 * @returns {string[]} what is wrong
 */
export function pageProblems(folder, server) {
  const index = path.join(folder, 'index.html');
  if (!fs.existsSync(index)) return ['index.html fehlt'];
  const html = fs.readFileSync(index, 'utf8');
  const wrong = [];
  const parts = [...html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  if (!parts.some((part) => part.endsWith('.js')) || !parts.some((part) => part.endsWith('.css'))) wrong.push('index.html lädt kein Programm oder kein Aussehen');
  for (const part of parts) if (!fs.existsSync(path.join(folder, part))) wrong.push(`${part} fehlt`);

  const allowed = /connect-src ([^;"]+)/.exec(html.replace(/&#39;/g, "'"))?.[1].trim().split(/\s+/) ?? [];
  const wanted = ["'self'", server, server.replace(/^http/, 'ws')];
  if (allowed.join(' ') !== wanted.join(' ')) wrong.push(`die Seiten dürfen nicht genau ${server} erreichen`);
  const texts = fs.readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((name) => TEXT.test(name))
    .map((name) => ({ name, text: fs.readFileSync(path.join(folder, name), 'utf8') }));
  if (!texts.some(({ name, text }) => name.endsWith('.js') && text.includes(server))) wrong.push(`das Programm kennt ${server} nicht`);
  if (server !== LOCAL_SERVER) for (const { name, text } of texts) if (PRIVATE_ADDRESS.test(text)) wrong.push(`${name} nennt eine Adresse auf einem eigenen Rechner`);
  return wrong;
}

/** What git says about the checkout: changed content too, not only the names. */
const checkout = () => read('git', ['status', '--porcelain']) + read('git', ['diff']);

/** Finished pages into the Xcode project. The sync may only touch what git ignores. */
function sync() {
  const before = checkout();
  run('npx', ['cap', 'sync', 'ios'], { log: 'cap-sync', minutes: 5 });
  if (checkout() !== before) fail(`"npx cap sync ios" hat Dateien des Projekts geändert, sie müssen erst eingecheckt werden:\n${read('git', ['status', '--short'])}`);
}

function build(kind) {
  const server = kind === 'live' ? publicSite() : LOCAL_SERVER;
  run('npx', ['vite', 'build', '--mode', 'ios'], { log: `pages-${kind}`, env: { APP_SERVER: server }, minutes: 5 });
  const wrong = pageProblems(PAGES, server);
  if (wrong.length) fail(`Die Seiten der App stimmen nicht:\n${wrong.map((line) => `  - ${line}`).join('\n')}`);
  sync();
  if (kind === 'simulator') {
    // Only this checkout: iOS allows plain http to the runner itself.
    for (const change of ['Add :NSAppTransportSecurity dict', 'Add :NSAppTransportSecurity:NSAllowsLocalNetworking bool true']) read('/usr/libexec/PlistBuddy', ['-c', change, PLIST]);
  }
  note(`Seiten der App: vollständig, Server ${server}`);
}

if (started(import.meta)) {
  const kind = process.argv[2];
  if (kind !== 'live' && kind !== 'simulator') fail('Aufruf: node scripts/ios/pages.mjs live|simulator');
  build(kind);
}
