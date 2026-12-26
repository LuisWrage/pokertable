/**
 * From the checked commit to TestFlight, on a macOS runner of .github/workflows/ios-testflight.yml. Each step gets only
 * the secrets it needs:
 *   signing [--create]   a keychain of its own with certificate and profile. Only --create may make new ones at Apple
 *   number               the next free build number
 *   archive              the signed app, packed for TestFlight, internal testing only
 *   verify               looks into the finished package
 *   upload               hands it to App Store Connect and waits for Apple's processing
 *   clean                removes keychain, keys and packages, whatever happened before
 * Nothing here revokes, submits for review or invites anybody.
 */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appProblems, entitlementProblems, readPlist } from './app.mjs';
import { highestBuild, nextBuildNumber } from './buildnumber.mjs';
import { publicSite } from './pages.mjs';
import { features, problems } from './settings.mjs';
import { fail, note, read, ROOT, run, started, WORK } from './tools.mjs';

const SECRET = path.join(WORK, 'signing');
const KEYCHAIN = path.join(SECRET, 'release.keychain-db');
const PLAN = path.join(WORK, 'release.json');
const PROJECT = path.join(ROOT, 'ios/App/App.xcodeproj/project.pbxproj');
const ARCHIVE = path.join(WORK, 'PokerClub.xcarchive');
const PACKAGE = path.join(WORK, 'package');
/** Xcode looks for profiles here. */
const PROFILES = path.join(os.homedir(), 'Library/Developer/Xcode/UserData/Provisioning Profiles');
const STAND_IN = 'app.pokerclub.test';
const WARN_DAYS = 30;
const DAY = 24 * 60 * 60_000;

const setting = (name) => process.env[name]?.trim() ?? '';
const kept = () => (fs.existsSync(PLAN) ? JSON.parse(fs.readFileSync(PLAN, 'utf8')) : {});
const keep = (more) => {
  fs.mkdirSync(WORK, { recursive: true });
  fs.writeFileSync(PLAN, JSON.stringify({ ...kept(), ...more }));
};
/** What the steps before found out, no secrets: identity, profile, build. */
function plan() {
  const all = kept();
  for (const name of ['identity', 'profile', 'build']) if (!all[name]) fail(`Ein früherer Schritt fehlt (${name}).`);
  return all;
}
const list = (wrong) => wrong.map((line) => `  - ${line}`).join('\n');

/** App Store Connect through the pinned Codemagic tools; the keys reach them as environment variables, never as arguments. */
const apple = (...args) => read('app-store-connect', [...args, '--disable-jwt-cache', '--no-color']);

/**
 * The app target gets the real identity. In the project file, not on the command line: there it would reach every
 * package of the app as well, and those have none.
 * @param {string} text project.pbxproj
 * @param {{ bundleId: string, team: string, profile: string, identity: string }} who
 */
export function signedProject(text, { bundleId, team, profile, identity }) {
  const own = {
    PRODUCT_BUNDLE_IDENTIFIER: bundleId, CODE_SIGN_STYLE: 'Manual', DEVELOPMENT_TEAM: team,
    PROVISIONING_PROFILE_SPECIFIER: `"${profile}"`, CODE_SIGN_IDENTITY: `"${identity}"`,
  };
  let found = 0;
  const result = text.replace(/buildSettings = \{\n([\s\S]*?)\n(\t*)\};/g, (block, body, indent) => {
    if (!body.includes(`PRODUCT_BUNDLE_IDENTIFIER = ${STAND_IN};`)) return block;
    found += 1;
    const rest = body.split('\n').filter((line) => !Object.keys(own).some((key) => new RegExp(`^\\s*"?${key}(?:\\[[^\\]]*\\])?"? = `).test(line)));
    return `buildSettings = {\n${[...rest, ...Object.entries(own).map(([key, value]) => `${indent}\t${key} = ${value};`)].join('\n')}\n${indent}};`;
  });
  if (!found) throw new Error(`Im Xcode-Projekt gibt es kein Ziel mit der Kennung ${STAND_IN}.`);
  return result;
}

const xml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** How Xcode packs the app. `testFlightInternalTestingOnly`: Apple itself then refuses this build for external testers and the store. */
export function exportOptions({ bundleId, team, profile, identity }) {
  const words = { method: 'app-store-connect', destination: 'export', signingStyle: 'manual', signingCertificate: identity, teamID: team };
  const switches = { testFlightInternalTestingOnly: true, manageAppVersionAndBuildNumber: false, uploadSymbols: true, stripSwiftSymbols: true };
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${Object.entries(words).map(([key, value]) => `\t<key>${key}</key>\n\t<string>${xml(value)}</string>`).join('\n')}
${Object.entries(switches).map(([key, on]) => `\t<key>${key}</key>\n\t<${on}/>`).join('\n')}
\t<key>provisioningProfiles</key>
\t<dict>
\t\t<key>${xml(bundleId)}</key>
\t\t<string>${xml(profile)}</string>
\t</dict>
</dict>
</plist>
`;
}

/**
 * Can this profile carry the app as it is switched?
 * @param {{ team: string, expires: number, devices: boolean, rights: Record<string, any> }} profile
 */
export function profileProblems(profile, { bundleId, team, features: on }, now = Date.now()) {
  const { rights } = profile;
  const wrong = [];
  if (profile.team !== team) wrong.push('es gehört zu einem anderen Team');
  if (rights['application-identifier'] !== `${team}.${bundleId}`) wrong.push('es gehört zu einer anderen App-Kennung');
  if (profile.devices) wrong.push('es ist kein App-Store-Profil');
  if (profile.expires <= now) wrong.push('es ist abgelaufen');
  if (on.push && rights['aps-environment'] !== 'production') wrong.push('Push Notifications fehlen');
  if (on.apple && !rights['com.apple.developer.applesignin']) wrong.push('Sign in with Apple fehlt');
  if (on.links && !rights['com.apple.developer.associated-domains']) wrong.push('Associated Domains fehlen');
  return wrong;
}

function readProfile(file) {
  const plain = `${file}.plist`;
  read('security', ['cms', '-D', '-i', file, '-o', plain]);
  const value = (key, form = 'raw') => read('plutil', ['-extract', key, form, '-o', '-', plain]);
  return {
    file, name: value('Name'), uuid: value('UUID'), team: value('TeamIdentifier.0'), expires: Date.parse(value('ExpirationDate')),
    devices: fs.readFileSync(plain, 'utf8').includes('<key>ProvisionedDevices</key>'), rights: JSON.parse(value('Entitlements', 'json')),
  };
}

const wanted = () => ({ bundleId: setting('IOS_BUNDLE_ID'), team: setting('APPLE_TEAM_ID'), features: features(process.env, publicSite()) });

function signing(create) {
  const missing = problems(process.env);
  if (missing.length) fail(`TestFlight ist noch nicht eingerichtet:\n${list(missing)}`);
  const want = wanted();
  fs.mkdirSync(SECRET, { recursive: true, mode: 0o700 });

  if (!JSON.parse(apple('bundle-ids', 'list', '--bundle-id-identifier', want.bundleId, '--strict-match-identifier', '--json')).length) {
    fail('Apple kennt die App-Kennung aus IOS_BUNDLE_ID nicht. Sie wird von Hand registriert (docs/ios/TESTFLIGHT.md, Schritt 2).');
  }
  const certificates = path.join(SECRET, 'certificates');
  const profiles = path.join(SECRET, 'profiles');
  const password = randomBytes(24).toString('hex');
  const env = { KEYCHAIN_PASSWORD: password };
  // Without --create this only reads. With it Apple makes what is missing, a certificate only when none fits the key.
  const got = run('app-store-connect', [
    'fetch-signing-files', want.bundleId, '--type', 'IOS_APP_STORE', '--strict-match-identifier', '--certificates-dir', certificates,
    '--profiles-dir', profiles, '--p12-password', '@env:KEYCHAIN_PASSWORD', '--disable-jwt-cache', '--no-color', ...(create ? ['--create'] : []),
  ], { log: 'signing-files', env, minutes: 10, allowFail: true });
  if (!got) fail(create ? 'Zertifikat oder Profil konnten nicht angelegt werden, der Grund steht darüber.' : 'Zu CERTIFICATE_PRIVATE_KEY gibt es bei Apple kein gültiges Zertifikat oder kein gültiges Profil. Einmal mit "Zertifikat und Profil anlegen" starten (docs/ios/TESTFLIGHT.md).');

  run('keychain', ['initialize', '--path', KEYCHAIN, '--password', '@env:KEYCHAIN_PASSWORD', '--timeout', '3600'], { log: 'keychain', env, minutes: 2 });
  run('keychain', ['add-certificates', '--path', KEYCHAIN, '--certificate', path.join(certificates, '*.p12'), '--certificate-password', '@env:KEYCHAIN_PASSWORD'], { log: 'keychain-certificates', env, minutes: 2 });
  fs.rmSync(certificates, { recursive: true, force: true });
  const [identity] = /[0-9A-F]{40}/.exec(read('security', ['find-identity', '-v', '-p', 'codesigning', KEYCHAIN])) ?? fail('Das Zertifikat ist nicht gültig oder passt nicht zu CERTIFICATE_PRIVATE_KEY.');

  const all = fs.readdirSync(profiles).filter((name) => name.endsWith('.mobileprovision')).map((name) => readProfile(path.join(profiles, name)));
  const good = all.filter((profile) => !profileProblems(profile, want).length).sort((a, b) => b.expires - a.expires)[0];
  if (!good) fail(`Kein Profil passt zu dieser App:\n${list(all.flatMap((profile) => profileProblems(profile, want)))}\n${create ? 'Das alte Profil bei Apple unter "Profiles" löschen und noch einmal starten.' : 'Wurde bei der App-Kennung eine Funktion ein- oder ausgeschaltet, einmal mit "Zertifikat und Profil anlegen" starten.'}`);
  fs.mkdirSync(PROFILES, { recursive: true });
  const installed = path.join(PROFILES, `${good.uuid}.mobileprovision`);
  fs.copyFileSync(good.file, installed);
  keep({ identity, profile: good.name, installed });

  const days = Math.floor((good.expires - Date.now()) / DAY);
  note(`Signatur: Zertifikat und Profil passen zusammen, gültig noch ${days} Tage`);
  if (days < WARN_DAYS) console.log(`::warning::Zertifikat oder Profil laufen in ${days} Tagen ab, siehe docs/ios/TESTFLIGHT.md.`);
}

function number() {
  const app = setting('IOS_APP_ID');
  const known = JSON.parse(apple('apps', 'list', '--bundle-id-identifier', setting('IOS_BUNDLE_ID'), '--strict-match-identifier', '--json'));
  if (!known.some(({ id }) => id === app)) fail('IOS_APP_ID und IOS_BUNDLE_ID gehören bei App Store Connect nicht zur selben App.');
  const highest = highestBuild(apple('get-latest-build-number', app, '--platform', 'IOS', '--all-versions'));
  const build = nextBuildNumber(process.env.GITHUB_RUN_NUMBER, highest);
  keep({ build });
  note(`Buildnummer ${build}, die höchste bei Apple ist ${highest ?? 'noch keine'}`);
}

function archive() {
  const want = wanted();
  const { build, profile, identity } = plan();
  const who = { ...want, profile, identity };
  fs.writeFileSync(PROJECT, signedProject(fs.readFileSync(PROJECT, 'utf8'), who));
  const { apple: signIn, push, links, host } = want.features;
  const yes = (on) => (on ? 'YES' : 'NO');
  run('xcodebuild', [
    '-project', 'ios/App/App.xcodeproj', '-scheme', 'App', '-configuration', 'Release', '-destination', 'generic/platform=iOS',
    '-derivedDataPath', path.join(WORK, 'DerivedData'), '-archivePath', ARCHIVE, `CURRENT_PROJECT_VERSION=${build}`,
    `PC_FEATURE_APPLE=${yes(signIn)}`, `PC_FEATURE_PUSH=${yes(push)}`, `PC_FEATURE_LINKS=${yes(links)}`, `PC_LINK_HOST=${host}`, 'archive',
  ], { log: 'archive', minutes: 30 });
  const options = path.join(WORK, 'ExportOptions.plist');
  fs.writeFileSync(options, exportOptions(who));
  run('xcodebuild', ['-exportArchive', '-archivePath', ARCHIVE, '-exportPath', PACKAGE, '-exportOptionsPlist', options], { log: 'export', minutes: 15 });
  note('Archiv und Paket: gebaut und signiert');
}

/** The one package of this run. */
function ipa() {
  const found = fs.existsSync(PACKAGE) ? fs.readdirSync(PACKAGE).filter((name) => name.endsWith('.ipa')) : [];
  if (found.length !== 1) fail('Es gibt nicht genau ein fertiges Paket.');
  return path.join(PACKAGE, found[0]);
}

function verify() {
  const want = wanted();
  const { build, profile } = plan();
  const folder = path.join(WORK, 'inside');
  fs.rmSync(folder, { recursive: true, force: true });
  run('ditto', ['-x', '-k', ipa(), folder], { log: 'unpack', minutes: 5 });
  const app = path.join(folder, 'Payload', fs.readdirSync(path.join(folder, 'Payload')).find((name) => name.endsWith('.app')) ?? fail('Im Paket liegt keine App.'));
  run('codesign', ['--verify', '--deep', '--strict', '--verbose=2', app], { log: 'signature', minutes: 5 });
  const rights = path.join(WORK, 'entitlements.plist');
  fs.writeFileSync(rights, read('codesign', ['--display', '--entitlements', '-', '--xml', app]));
  const wrong = [
    ...appProblems(app, { server: publicSite(), bundleId: want.bundleId, build, features: want.features }),
    ...entitlementProblems(readPlist(rights), want),
    ...(readProfile(path.join(app, 'embedded.mobileprovision')).name === profile ? [] : ['im Paket liegt ein anderes Profil']),
  ];
  if (wrong.length) fail(`Das Paket ist nicht in Ordnung und wird nicht hochgeladen:\n${list(wrong)}`);
  note(`Paket geprüft: Version ${readPlist(path.join(app, 'Info.plist')).CFBundleShortVersionString} (${build}), Signatur, Rechte und Zieladresse stimmen`);
}

/** What Apple says about the build of this run: PROCESSING, VALID, INVALID, FAILED, or null while it is unknown there. */
function processing(app, build) {
  const [found] = JSON.parse(apple('builds', 'list', '--application-id', app, '--build-version-number', String(build), '--json'));
  return found?.attributes.processingState ?? null;
}

async function upload() {
  const app = setting('IOS_APP_ID');
  const { build } = plan();
  if (processing(app, build)) fail(`Build ${build} liegt schon bei Apple. Es wird nichts zweimal hochgeladen; ein neuer Start nimmt die nächste Nummer.`);
  // Upload only: without further options this neither asks for a review nor touches a group.
  const sent = run('app-store-connect', ['publish', '--path', ipa(), '--altool-retries', '1', '--disable-jwt-cache', '--no-color'], { log: 'upload', minutes: 30, allowFail: true });
  if (!sent) fail(`Der Upload von Build ${build} ist nicht bestätigt. Zuerst in App Store Connect unter TestFlight nachsehen, ob er dort liegt, dann erst neu starten.`);
  note(`Upload: Build ${build} ist bei Apple angekommen`);
  for (const end = Date.now() + 20 * 60_000; Date.now() < end; await new Promise((r) => setTimeout(r, 30_000))) {
    const state = processing(app, build);
    if (state === 'VALID') return note(`Verarbeitung: fertig. Build ${build} steht in App Store Connect unter TestFlight bereit`);
    if (state === 'INVALID' || state === 'FAILED') fail(`Apple hat Build ${build} nicht angenommen (${state}). Der Grund steht in der Mail von Apple und in App Store Connect.`);
  }
  return note('Verarbeitung: bei Apple noch nicht fertig. Apple schickt eine Mail, wenn der Build bereit ist');
}

function clean() {
  if (fs.existsSync(KEYCHAIN)) {
    run('keychain', ['use-login'], { log: 'keychain-login', allowFail: true });
    run('keychain', ['delete', '--path', KEYCHAIN], { log: 'keychain-delete', allowFail: true });
  }
  const { installed } = kept();
  // The upload tool puts the API key here for a moment, and the tools write a log of their own into the temp folder.
  const keys = path.join(os.homedir(), '.private_keys');
  const logs = fs.readdirSync(os.tmpdir()).filter((name) => /^codemagic-.*\.log/.test(name)).map((name) => path.join(os.tmpdir(), name));
  for (const left of [installed, WORK, keys, ...logs]) if (left) fs.rmSync(left, { recursive: true, force: true });
  if (fs.existsSync(SECRET)) fail('Die Schlüssel auf dem Runner ließen sich nicht löschen.');
  console.log('Schlüsselbund, Schlüssel und Pakete sind gelöscht.');
}

if (started(import.meta)) {
  const [name, option] = process.argv.slice(2);
  const step = { signing: () => signing(option === '--create'), number, archive, verify, upload, clean }[name];
  if (!step) fail('Aufruf: node scripts/ios/release.mjs signing|number|archive|verify|upload|clean');
  await step();
}
