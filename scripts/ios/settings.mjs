/**
 * Every setting of the GitHub environment `ios-testflight`, in one place: the workflow, the check before it and
 * docs/ios/TESTFLIGHT.md use these names (tests/iosDelivery.test.ts compares them).
 */
import { createPrivateKey } from 'node:crypto';

const HOST = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

/** A key that opens without a password and is of the wanted kind. A Windows clipboard may bring CRLF. */
function key(value, kind, test = () => true) {
  try {
    const opened = createPrivateKey(value.replace(/\r\n/g, '\n').trim());
    return opened.asymmetricKeyType === kind && test(opened);
  } catch {
    return false;
  }
}

const yesNo = (value) => value === 'YES' || value === 'NO';

/** @type {Array<{ name: string, kind: 'variable' | 'secret', optional?: true, ok: (value: string) => boolean, shape: string }>} */
export const SETTINGS = [
  {
    name: 'IOS_BUNDLE_ID', kind: 'variable', shape: 'umgekehrte Adresse wie com.beispiel.app, nicht die Test-Kennung',
    ok: (v) => /^[A-Za-z][A-Za-z0-9-]*(?:\.[A-Za-z0-9-]+){1,9}$/.test(v) && v.length <= 155 && !/\.test$/i.test(v) && !/^com\.(?:example|beispiel)\./i.test(v),
  },
  { name: 'APPLE_TEAM_ID', kind: 'variable', shape: '10 Zeichen, Großbuchstaben und Ziffern', ok: (v) => /^[A-Z0-9]{10}$/.test(v) },
  { name: 'IOS_APP_ID', kind: 'variable', shape: 'nur Ziffern (die Apple-ID der App)', ok: (v) => /^[1-9]\d{7,12}$/.test(v) },
  { name: 'PC_FEATURE_APPLE', kind: 'variable', optional: true, shape: 'YES oder NO', ok: yesNo },
  { name: 'PC_FEATURE_PUSH', kind: 'variable', optional: true, shape: 'YES oder NO', ok: yesNo },
  { name: 'PC_FEATURE_LINKS', kind: 'variable', optional: true, shape: 'YES oder NO', ok: yesNo },
  { name: 'PC_LINK_HOST', kind: 'variable', optional: true, shape: 'nur der Name der Seite, ohne https:// und ohne /', ok: (v) => HOST.test(v) },
  { name: 'APP_STORE_CONNECT_KEY_IDENTIFIER', kind: 'secret', shape: 'die Schlüssel-ID, etwa 10 Zeichen', ok: (v) => /^[A-Z0-9]{8,12}$/.test(v) },
  {
    name: 'APP_STORE_CONNECT_ISSUER_ID', kind: 'secret', shape: 'die Issuer-ID, fünf Gruppen mit Bindestrichen',
    ok: (v) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v),
  },
  {
    name: 'APP_STORE_CONNECT_PRIVATE_KEY', kind: 'secret', shape: 'der ganze Inhalt der Datei AuthKey_….p8',
    ok: (v) => key(v, 'ec'),
  },
  {
    name: 'CERTIFICATE_PRIVATE_KEY', kind: 'secret', shape: 'der ganze Inhalt der Schlüsseldatei, RSA mit 2048 Bit, ohne Passwort',
    ok: (v) => key(v, 'rsa', (opened) => opened.asymmetricKeyDetails?.modulusLength === 2048),
  },
];

/** The workflow says only that a secret exists as long as no step needs it: `<NAME>_IS_SET` is `true` or `false`. */
const PRESENT = '_IS_SET';

/**
 * What keeps a release from starting. Names and shapes only, never a value.
 * @param {Record<string, string | undefined>} env
 * @param {{ presence?: boolean }} [options] `presence`: secrets are known by `<NAME>_IS_SET` alone
 * @returns {string[]}
 */
export function problems(env, { presence = false } = {}) {
  const found = [];
  for (const { name, kind, optional, ok, shape } of SETTINGS) {
    if (presence && kind === 'secret') {
      if (env[name + PRESENT] !== 'true') found.push(`${name} fehlt (Secret)`);
      continue;
    }
    const value = env[name]?.trim() ?? '';
    if (!value) {
      if (!optional) found.push(`${name} fehlt (${kind === 'secret' ? 'Secret' : 'Variable'})`);
    } else if (!ok(value)) found.push(`${name} hat nicht die richtige Form: ${shape}`);
  }
  return found;
}

/**
 * The switches as the build gets them. Whatever is not set is off; `host` is the public site unless PC_LINK_HOST names
 * another one.
 * @param {Record<string, string | undefined>} env
 * @param {string} site
 */
export function features(env, site) {
  const on = (name) => env[name]?.trim() === 'YES';
  return { apple: on('PC_FEATURE_APPLE'), push: on('PC_FEATURE_PUSH'), links: on('PC_FEATURE_LINKS'), host: env.PC_LINK_HOST?.trim() || new URL(site).hostname };
}
