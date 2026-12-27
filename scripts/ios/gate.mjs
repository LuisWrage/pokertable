/**
 * May this commit go to TestFlight? Only the main branch, only by hand, and only when both checks, Prüfung and iOS, were
 * green for exactly this commit. Reads GitHub with the token of the run and changes nothing.
 */
import { fail, note, started } from './tools.mjs';

const CHECKS = [{ file: 'check.yml', name: 'Prüfung' }, { file: 'ios.yml', name: 'iOS' }];

/**
 * @param {{ GITHUB_REF?: string, GITHUB_EVENT_NAME?: string }} env
 * @returns {string | null} why not, or null
 */
export function wrongStart(env) {
  if (env.GITHUB_EVENT_NAME !== 'workflow_dispatch') return 'TestFlight startet nur von Hand.';
  if (env.GITHUB_REF !== 'refs/heads/main') return 'TestFlight nimmt nur den Branch main. Bei "Use workflow from" main auswählen.';
  return null;
}

/**
 * The newest run of a check for one commit decides; an older green one does not count against a newer red one.
 * @param {Array<{ head_sha: string, event: string, status: string, conclusion: string | null, run_number: number, head_repository?: { full_name?: string } | null }>} runs
 * @returns {string | null} what is wrong, or null
 */
export function notGreen(runs, sha, repository) {
  const [newest] = runs
    .filter((run) => run.head_sha === sha && ['push', 'workflow_dispatch'].includes(run.event) && run.head_repository?.full_name === repository)
    .sort((a, b) => b.run_number - a.run_number);
  if (!newest) return 'für diesen Stand nie gelaufen';
  if (newest.status !== 'completed') return 'läuft noch';
  return newest.conclusion === 'success' ? null : 'nicht bestanden';
}

async function check() {
  const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_TOKEN } = process.env;
  const start = wrongStart(process.env);
  if (start) fail(start);
  const wrong = [];
  for (const { file, name } of CHECKS) {
    const response = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/actions/workflows/${file}/runs?head_sha=${GITHUB_SHA}&per_page=100`, {
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${GITHUB_TOKEN}` },
    });
    if (!response.ok) fail(`GitHub sagt nicht, ob "${name}" bestanden ist (${response.status}).`);
    const why = notGreen((await response.json()).workflow_runs, GITHUB_SHA, GITHUB_REPOSITORY);
    if (why) wrong.push(`${name}: ${why}`);
  }
  if (wrong.length) fail(`Dieser Stand darf noch nicht zu TestFlight:\n${wrong.map((line) => `  - ${line}`).join('\n')}\nUnter Actions den genannten Ablauf für diesen Stand abwarten oder noch einmal starten ("Re-run", bei iOS auch "Run workflow").`);
  note(`Prüfung und iOS sind für ${GITHUB_SHA.slice(0, 7)} grün.`);
}

if (started(import.meta)) await check();
