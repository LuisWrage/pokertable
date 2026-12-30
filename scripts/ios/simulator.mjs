/**
 * The app on a simulated iPhone, step by step, so each has its own result:
 *   node scripts/ios/simulator.mjs device    compiles like for a real iPhone, unsigned (the pages must be `live`)
 *   node scripts/ios/simulator.mjs compile   compiles the app and its tests for the simulator (pages: `simulator`)
 *   node scripts/ios/simulator.mjs start     the app starts and shows the lobby (LobbyTests)
 *   node scripts/ios/simulator.mjs show      puts small pictures of the tests into the log, and the words of the page where one failed
 *   node scripts/ios/simulator.mjs network   a real hand against a second player (HandTests) and a sign-in (AccountTests);
 *                                            server, partner and the stand-in for Google run here
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appProblems } from './app.mjs';
import { LOCAL_SERVER, publicSite } from './pages.mjs';
import { fail, note, read, redact, REPORT, ROOT, run, started, trimLog, WORK } from './tools.mjs';

const PROJECT = ['-project', 'ios/App/App.xcodeproj', '-scheme', 'App'];
const BUILD = path.join(WORK, 'DerivedData');
const DEVICE_BUILD = path.join(WORK, 'device');
/** The app for real iPhones, once `device` has compiled it. */
export const DEVICE_APP = path.join(DEVICE_BUILD, 'Build/Products/Release-iphoneos/App.app');
const PARTNER = 'http://localhost:7788';
const CALM_MS = 5 * 60_000;

/**
 * An iPhone of the newest iOS on this runner: the plain model if there is one, any other iPhone else.
 * @param {{ devices: Record<string, Array<{ name: string, udid: string, isAvailable: boolean }>> }} list `xcrun simctl list -j`
 */
export function chooseIphone(list) {
  const systems = Object.entries(list.devices)
    .map(([system, devices]) => ({ version: /\.iOS-(\d+)-(\d+)/.exec(system), phones: devices.filter((d) => d.isAvailable && d.name.startsWith('iPhone')) }))
    .filter(({ version, phones }) => version && phones.length)
    .sort((a, b) => b.version[1] - a.version[1] || b.version[2] - a.version[2]);
  if (!systems.length) return null;
  const [{ version, phones }] = systems;
  const phone = phones.find((d) => /^iPhone \d+$/.test(d.name)) ?? phones[0];
  return { udid: phone.udid, name: phone.name, ios: `${version[1]}.${version[2]}` };
}

/**
 * Xcode also calls it a success when no test was found or all were skipped; that proves nothing here.
 * @param {{ result?: string, passedTests?: number, failedTests?: number, skippedTests?: number }} summary
 * @returns {string | null} what is wrong, or null
 */
export function testProblem(summary) {
  const { result, passedTests = 0, failedTests = 0, skippedTests = 0 } = summary;
  if (failedTests > 0) return `${failedTests} nicht bestanden`;
  if (passedTests === 0) return 'kein Test ist gelaufen';
  if (skippedTests > 0) return `${skippedTests} übersprungen`;
  return result === 'Passed' ? null : `Ergebnis ${result ?? 'unbekannt'}`;
}

function iphone() {
  const phone = chooseIphone(JSON.parse(read('xcrun', ['simctl', 'list', 'devices', 'available', '-j'])));
  if (!phone) fail('Auf diesem Runner gibt es kein simuliertes iPhone.');
  return phone;
}

const target = (phone) => ['-destination', `platform=iOS Simulator,id=${phone.udid}`, '-derivedDataPath', BUILD];

function compileForDevice() {
  run('xcodebuild', [...PROJECT, '-configuration', 'Release', '-destination', 'generic/platform=iOS', '-derivedDataPath', DEVICE_BUILD, 'CODE_SIGNING_ALLOWED=NO', 'build'], { log: 'compile-device', minutes: 25 });
  const wrong = appProblems(DEVICE_APP, { server: publicSite() });
  if (wrong.length) fail(`Die App für das iPhone stimmt nicht:\n${wrong.map((line) => `  - ${line}`).join('\n')}`);
  note('Kompilieren für echte iPhones (Release, ohne Signatur): bestanden');
}

function compileForSimulator() {
  const phone = iphone();
  // Signed for this machine only: without any signature the simulator refuses the keychain.
  run('xcodebuild', [...PROJECT, '-configuration', 'Debug', ...target(phone), 'build-for-testing'], { log: 'compile-simulator', minutes: 25 });
  note(`Kompilieren für den Simulator: bestanden (${phone.name}, iOS ${phone.ios})`);
}

/** Pictures the tests made, and after a failure what stood on the screen in words, under the names the tests gave them. */
function savePictures(result, name) {
  const folder = path.join(WORK, `pictures-${name}`);
  fs.rmSync(folder, { recursive: true, force: true });
  if (!run('xcrun', ['xcresulttool', 'export', 'attachments', '--path', result, '--output-path', folder], { log: `pictures-${name}`, allowFail: true })) return;
  const attachments = JSON.parse(fs.readFileSync(path.join(folder, 'manifest.json'), 'utf8')).flatMap((test) => test.attachments ?? []);
  fs.mkdirSync(REPORT, { recursive: true });
  for (const [i, { exportedFileName, suggestedHumanReadableName }] of attachments.entries()) {
    if (!/\.(?:png|jpe?g|heic|txt)$/i.test(exportedFileName)) continue;
    const called = (suggestedHumanReadableName ?? exportedFileName).replace(/_\d+_[0-9A-F-]{36}(?=\.\w+$)/i, '').replace(/[^\w.-]+/g, '-');
    fs.copyFileSync(path.join(folder, exportedFileName), path.join(REPORT, `${name}-${String(i + 1).padStart(2, '0')}-${called}`));
  }
}

/** How busy the computer is, for the log: a test that ran out of time reads differently on a crowded one. */
function crowd() {
  const words = (command, ...args) => (spawnSync(command, args, { encoding: 'utf8', timeout: 20_000 }).stdout ?? '').trim();
  const top = words('ps', '-Awwro', 'pcpu,rss,comm').split('\n').slice(1, 5).map((line) => {
    const [cpu, kb, ...file] = line.trim().split(/\s+/);
    const where = file.join(' ');
    return `${path.basename(where)}${/CoreSimulator|\.simruntime/.test(where) ? ' (Simulator)' : ''} ${Math.round(Number(cpu))} % ${Math.round(Number(kb) / 1024)} MB`;
  });
  return `Last ${os.loadavg()[0].toFixed(1)} auf ${os.cpus().length} Kernen, Auslagerung ${words('sysctl', '-n', 'vm.swapusage')}; ${top.join(', ')}`;
}

/**
 * The service for notifications is busy without end on a runner, and the system's log with it: together more than one core
 * of three or four. No test needs it: notifications are switched off in the test build.
 */
function quiet(phone) {
  run('xcrun', ['simctl', 'spawn', phone.udid, 'launchctl', 'bootout', 'system/com.apple.apsd'], { log: 'quiet-simulator', minutes: 1, allowFail: true });
}

/** A simulator that has just started sorts itself for minutes; tests that begin meanwhile fail for its sake. */
async function calm() {
  for (const end = Date.now() + CALM_MS; Date.now() < end && os.loadavg()[0] > os.cpus().length; ) await new Promise((r) => setTimeout(r, 5000));
  console.log(`Vor dem Test: ${crowd()}`);
}

/**
 * What the computer was busy with, one line per look, from the output of `top` in its logging mode.
 * @param {string} text
 */
export function busyLines(text) {
  return text.split(/^(?=Processes:)/m).filter((look) => look.startsWith('Processes:')).map((look) => {
    const word = (pattern) => pattern.exec(look)?.[1] ?? '?';
    const list = look.split(/^COMMAND.*\n/m)[1] ?? '';
    const busy = [...list.matchAll(/^(.+?)\s+([\d.]+)\s+(\S+)\s*$/gm)].map(([, name, cpu, memory]) => `${name} ${Math.round(Number(cpu))} % ${memory}`);
    return `${word(/^\d{4}\/\d\d\/\d\d (\S+)/m)} Last ${word(/^Load Avg: ([\d.]+)/m)}, frei ${word(/([\d.]+%) idle/)}: ${busy.join(', ')}`;
  });
}

/** Looks at the busiest programs every half minute while a test holds this one up. */
function watchCrowd(name) {
  const file = path.join(WORK, `busy-${name}.log`);
  const out = fs.openSync(file, 'w');
  const top = spawn('top', ['-l', '0', '-s', '30', '-n', '7', '-o', 'cpu', '-stats', 'command,cpu,mem'], { stdio: ['ignore', out, 'ignore'] });
  top.on('error', () => {});
  return () => {
    top.kill();
    fs.closeSync(out);
    // The first look has nothing to compare with and shows no shares.
    console.log(`::group::Auslastung ${name}\n${busyLines(fs.readFileSync(file, 'utf8')).slice(1).join('\n')}\n::endgroup::`);
  };
}

/**
 * "Reduce motion" of iOS. Playing a hand, the simulated iPhone draws every flying card without a graphics card; the Mac of
 * the runner then has no time left for the test's taps.
 */
function reduceMotion(phone) {
  run('xcrun', ['simctl', 'spawn', phone.udid, 'defaults', 'write', 'com.apple.Accessibility', 'ReduceMotionEnabled', '-bool', 'true'], { log: 'reduce-motion', minutes: 1, allowFail: true });
}

async function runTests(name, tests, { still = false } = {}) {
  const phone = iphone();
  if (!run('xcrun', ['simctl', 'bootstatus', phone.udid, '-b'], { log: `boot-${name}`, minutes: 8, allowFail: true })) return 'der Simulator startet nicht';
  quiet(phone);
  if (still) reduceMotion(phone);
  await calm();
  const result = path.join(WORK, `${name}.xcresult`);
  fs.rmSync(result, { recursive: true, force: true });
  const seen = watchCrowd(name);
  const green = run('xcodebuild', [
    ...PROJECT, '-configuration', 'Debug', ...target(phone), '-resultBundlePath', result, '-parallel-testing-enabled', 'NO',
    // After a failure Xcode would examine the whole computer while the next test already runs.
    '-collect-test-diagnostics', 'never',
    '-test-timeouts-enabled', 'YES', '-maximum-test-execution-time-allowance', '900', `-only-testing:AppUITests/${tests}`, 'test-without-building',
  ], { log: `test-${name}`, minutes: 30, allowFail: true });
  seen();
  if (!fs.existsSync(result)) return 'Xcode hat kein Ergebnis hinterlassen';
  savePictures(result, name);
  console.log(`Nach dem Test: ${crowd()}`);
  const summary = JSON.parse(read('xcrun', ['xcresulttool', 'get', 'test-results', 'summary', '--path', result, '--compact']));
  for (const { testName, failureText } of summary.testFailures ?? []) console.log(`${testName}: ${redact(failureText ?? '')}`);
  return testProblem(summary) ?? (green ? null : 'xcodebuild meldet einen Fehler');
}

async function start() {
  const wrong = await runTests('lobby', 'LobbyTests');
  if (wrong) fail(`Start der App (LobbyTests): ${wrong}.`);
  note('Start und Lobby (LobbyTests): bestanden');
}

/** A server of this machine; its log becomes part of the report when it stops. */
function serve(name, ...command) {
  const file = path.join(WORK, `${name}.log`);
  fs.mkdirSync(WORK, { recursive: true });
  const out = fs.openSync(file, 'w');
  const child = spawn(process.execPath, command, { cwd: ROOT, stdio: ['ignore', out, out] });
  const gone = new Promise((resolve) => child.on('exit', resolve));
  return {
    child,
    async stop() {
      child.kill();
      await Promise.race([gone, new Promise((r) => setTimeout(r, 10_000))]);
      fs.closeSync(out);
      fs.mkdirSync(REPORT, { recursive: true });
      fs.writeFileSync(path.join(REPORT, `${name}.txt`), trimLog(redact(fs.readFileSync(file, 'utf8'))));
    },
  };
}

async function answers(server, url, seconds) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await new Promise((r) => setTimeout(r, 500))) {
    if (server.child.exitCode !== null) return false;
    if (await fetch(url, { signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false)) return true;
  }
  return false;
}

async function network() {
  const running = [];
  let wrong = null;
  try {
    running.push(serve('server', 'scripts/dev.mjs', '--built'));
    if (!(await answers(running[0], `${LOCAL_SERVER}/`, 120))) wrong = 'der Server auf dem Runner antwortet nicht';
    else {
      running.push(serve('partner', 'scripts/ios/partner.mjs'));
      if (!(await answers(running[1], `${PARTNER}/state`, 60))) wrong = 'der Browser des zweiten Spielers startet nicht';
      else {
        const hand = await runTests('hand', 'HandTests', { still: true });
        console.log(`Zweiter Spieler am Ende: ${await fetch(`${PARTNER}/state`).then((r) => r.text(), () => 'keine Antwort')}`);
        const account = await runTests('account', 'AccountTests');
        wrong = [hand && `HandTests: ${hand}`, account && `AccountTests: ${account}`].filter(Boolean).join('; ') || null;
      }
    }
  } finally {
    for (const server of running.reverse()) await server.stop();
  }
  if (wrong) fail(`Spiel über das Netz: ${wrong}.`);
  note('Spiel über das Netz (HandTests) und Anmeldung (AccountTests): bestanden, echter Server und zweiter Browser auf dem Runner');
}

/** The report is a file to download; this is the same for the eyes of somebody who only has the log. */
function show() {
  const files = fs.existsSync(REPORT) ? fs.readdirSync(REPORT) : [];
  for (const name of files.filter((file) => file.endsWith('.txt') && file.includes('Element-tree'))) {
    const words = redact(fs.readFileSync(path.join(REPORT, name), 'utf8')).split('\n').filter((line) => /label:|value:/.test(line));
    console.log(`::group::${name}\n${words.slice(0, 150).map((line) => line.trim().slice(0, 200)).join('\n')}\n::endgroup::`);
  }
  for (const name of files.filter((file) => /\.(?:png|jpe?g|heic)$/i.test(file))) {
    const small = path.join(WORK, 'small.jpg');
    if (!run('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '55', '-Z', '900', path.join(REPORT, name), '--out', small], { log: 'small', allowFail: true })) continue;
    console.log(`::group::Bild ${name}\n${fs.readFileSync(small).toString('base64')}\n::endgroup::`);
  }
}

if (started(import.meta)) {
  const step = { device: compileForDevice, compile: compileForSimulator, start, network, show }[process.argv[2]];
  if (!step) fail('Aufruf: node scripts/ios/simulator.mjs device|compile|start|network|show');
  await step();
}
