/**
 * Are all settings for TestFlight there, and do they look right? Prints names and shapes, never a value, and calls nobody.
 *   node scripts/ios/preflight.mjs              every setting from the environment variables of the same name
 *   node scripts/ios/preflight.mjs --presence   secrets only as <NAME>_IS_SET=true, as long as no step needs them
 */
import { problems, SETTINGS } from './settings.mjs';
import { fail } from './tools.mjs';

const presence = process.argv.includes('--presence');
const found = problems(process.env, { presence });
if (found.length) fail(`TestFlight ist noch nicht eingerichtet:\n${found.map((line) => `  - ${line}`).join('\n')}\nWoher jeder Wert kommt, steht in docs/ios/TESTFLIGHT.md.`);
console.log(`Alle ${SETTINGS.filter((s) => !s.optional).length} nötigen Einstellungen sind da${presence ? '' : ' und haben die richtige Form'}.`);
