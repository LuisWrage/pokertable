/** The build number: Apple takes every number once and wants each later one to be higher. */

/**
 * The number of the workflow run, or one more than the highest that App Store Connect knows. So a run that is started
 * again never offers a number that was already uploaded.
 * @param {number | string} run      GITHUB_RUN_NUMBER
 * @param {string | null} highest    the highest number in App Store Connect, null before the first upload
 */
export function nextBuildNumber(run, highest) {
  const own = whole(run, 'Die Nummer des Laufs');
  return highest === null ? own : Math.max(own, whole(highest, 'Die höchste Buildnummer bei Apple') + 1);
}

function whole(value, what) {
  if (!/^[1-9]\d{0,8}$/.test(String(value))) throw new Error(`${what} ist keine ganze Zahl.`);
  return Number(value);
}

/**
 * The answer of `app-store-connect get-latest-build-number`: a number, or nothing when there is no build yet.
 * @param {string} printed
 */
export function highestBuild(printed) {
  return printed.trim() || null;
}
