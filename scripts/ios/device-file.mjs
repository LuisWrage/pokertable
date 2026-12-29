/**
 * The app that `simulator.mjs device` compiled, packed as PokerClub.ipa for one's own iPhone. It is not signed; the program
 * that puts it on the phone does that.
 *   node scripts/ios/device-file.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { DEVICE_APP } from './simulator.mjs';
import { fail, note, read, run, WORK } from './tools.mjs';

if (!fs.existsSync(DEVICE_APP)) fail('Erst kompilieren: node scripts/ios/simulator.mjs device');
const folder = path.join(WORK, 'file');
const file = path.join(folder, 'PokerClub.ipa');
fs.rmSync(folder, { recursive: true, force: true });
fs.mkdirSync(path.join(folder, 'Payload'), { recursive: true });
run('ditto', [DEVICE_APP, path.join(folder, 'Payload', 'App.app')], { log: 'file-copy', minutes: 5 });
run('ditto', ['-c', '-k', '--keepParent', path.join(folder, 'Payload'), file], { log: 'file-pack', minutes: 5 });

const inside = read('unzip', ['-Z1', file]).split('\n');
for (const needed of ['Payload/App.app/App', 'Payload/App.app/Info.plist', 'Payload/App.app/public/index.html']) {
  if (!inside.includes(needed)) fail(`In der App-Datei fehlt ${needed}.`);
}
const kind = read('lipo', ['-archs', path.join(DEVICE_APP, 'App')]).trim();
if (kind !== 'arm64') fail(`Die App ist für ${kind} gebaut, nicht für ein iPhone.`);
note(`App-Datei: ${(fs.statSync(file).size / 1e6).toFixed(1)} MB, ${inside.length} Einträge, ohne Signatur`);
