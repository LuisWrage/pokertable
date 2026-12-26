/** Starting programs, keeping their logs clean and stopping with a plain sentence: shared by the iOS scripts. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..', '..');
/** Everything the scripts make on a runner; .gitignore of the runner's checkout never sees it. */
export const WORK = path.resolve(process.env.IOS_WORK ?? path.join(process.env.RUNNER_TEMP ?? path.join(ROOT, 'tmp'), 'ios-work'));
/** What a workflow may upload as an artifact. */
export const REPORT = path.join(WORK, 'report');

const KEPT_LINES = 400;
const TELLING = /\b(?:error|fatal|warning):|\*\* .+ \*\*|Test (?:Case|Suite)|Testing failed|exited with|ditto:|failed/i;

/**
 * Logs of a public repository are public: names in certificates, mail addresses, keys and the home folder go out.
 * @param {string} text
 */
export function redact(text) {
  return text
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[private key]')
    .replace(/((?:Apple|iPhone|iOS) (?:Distribution|Development|Developer)): [^"\n(]*(?:\([A-Z0-9]{10}\))?/g, '$1: [name]')
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[token]')
    .replace(/[\w.+-]+@[\w-]+\.[A-Za-z]{2,}/g, '[mail]')
    .replace(/\/Users\/[^/\s"']+/g, '~');
}

/**
 * The part of a log somebody wants to read: every telling line, and the end as it was.
 * @param {string} text
 */
export function trimLog(text, kept = KEPT_LINES) {
  const lines = text.split('\n');
  if (lines.length <= kept) return text;
  const end = lines.slice(-Math.floor(kept / 2));
  const telling = lines.slice(0, -end.length).filter((line) => TELLING.test(line)).slice(-(kept - end.length));
  return [...telling, `… ${lines.length - telling.length - end.length} lines left out …`, ...end].join('\n');
}

/** Ends the script with a sentence for whoever started the workflow; GitHub shows it above the log. */
export function fail(message) {
  console.error(process.env.GITHUB_ACTIONS ? `::error::${message.replace(/\n/g, '%0A')}` : message);
  process.exit(1);
}

/** One line for the page of the run. */
export function note(line) {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`);
}

/**
 * Runs a program and stops everything if it does. Its whole output goes to a cleaned, shortened log; the console shows
 * the end of it when something is wrong.
 * @param {{ log: string, env?: Record<string, string>, cwd?: string, minutes?: number, allowFail?: boolean }} options
 */
export function run(command, args, { log, env, cwd = ROOT, minutes = 30, allowFail = false }) {
  const result = spawnSync(command, args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 1 << 30, timeout: minutes * 60_000 });
  const text = trimLog(redact(`${result.stdout ?? ''}${result.stderr ?? ''}`));
  fs.mkdirSync(REPORT, { recursive: true });
  fs.writeFileSync(path.join(REPORT, `${log}.txt`), text);
  const ok = !result.error && result.status === 0;
  if (!ok) {
    console.error(text.split('\n').slice(-120).join('\n'));
    const why = result.error ? result.error.message : `Exit ${result.status ?? result.signal}`;
    if (!allowFail) fail(`${log}: nicht bestanden (${redact(why)}).`);
  }
  return ok;
}

/** What a program prints, without any log. Stops when the program fails; its own words are cleaned first. */
export function read(command, args, { env, cwd = ROOT } = {}) {
  const result = spawnSync(command, args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 10 * 60_000 });
  if (result.error || result.status !== 0) {
    fail(`${path.basename(command)} ${args[0] ?? ''}: ${redact(result.error?.message ?? (result.stderr || `Exit ${result.status}`)).trim().slice(-600)}`);
  }
  return result.stdout.trim();
}

/** True when this file was started itself, not imported by a test. */
export const started = (meta) => !!process.argv[1] && fs.realpathSync(process.argv[1]) === meta.filename;
