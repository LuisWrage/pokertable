/** The exact Xcode of this project or a clear no, then every version that made this build: node scripts/ios/toolchain.mjs */
import fs from 'node:fs';
import path from 'node:path';
import { fail, note, read, ROOT, started } from './tools.mjs';

const XCODE = '26.6';

/** @param {string} printed `xcodebuild -version` */
export const isWantedXcode = (printed) => printed.split('\n')[0] === `Xcode ${XCODE}`;

if (started(import.meta)) {
  const folder = process.env.DEVELOPER_DIR;
  if (!folder || !fs.existsSync(folder)) fail(`Xcode ${XCODE} liegt nicht unter ${folder ?? 'DEVELOPER_DIR'}. Auf diesem Runner gibt es: ${fs.readdirSync('/Applications').filter((name) => name.startsWith('Xcode')).join(', ') || 'kein Xcode'}.`);
  const xcode = read('xcodebuild', ['-version']);
  if (!isWantedXcode(xcode)) fail(`Gebraucht wird Xcode ${XCODE}, da ist ${xcode.split('\n')[0]}.`);
  note(`${xcode.replace('\n', ', ')}, iOS SDK ${read('xcrun', ['--sdk', 'iphoneos', '--show-sdk-version'])}, Node ${process.version}, npm ${read('npm', ['--version'])}, Capacitor ${JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules/@capacitor/cli/package.json'), 'utf8')).version}`);
  console.log(read('xcrun', ['simctl', 'list', 'devices', 'available']));
}
