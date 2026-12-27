/** A finished App.app under the magnifying glass: name, version, network rules, switches and the pages inside. */
import fs from 'node:fs';
import path from 'node:path';
import { pageProblems } from './pages.mjs';
import { read } from './tools.mjs';

const yes = (on) => (on ? 'YES' : 'NO');

/** @param {string} file any property list without dates */
export const readPlist = (file) => JSON.parse(read('plutil', ['-convert', 'json', '-o', '-', file]));

/**
 * @param {Record<string, any>} info Info.plist of the app
 * @param {{ bundleId?: string, build?: number, features?: { apple: boolean, push: boolean, links: boolean } }} wanted
 */
export function infoProblems(info, { bundleId, build, features = { apple: false, push: false, links: false } } = {}) {
  const wrong = [];
  if ('NSAppTransportSecurity' in info) wrong.push('Info.plist lockert die Regeln für das Netz (NSAppTransportSecurity)');
  if (bundleId && info.CFBundleIdentifier !== bundleId) wrong.push('die Bundle-ID ist nicht die aus den Einstellungen');
  if (build && info.CFBundleVersion !== String(build)) wrong.push(`die Buildnummer ist ${info.CFBundleVersion}, nicht ${build}`);
  if (!/^\d+(?:\.\d+){1,2}$/.test(info.CFBundleShortVersionString ?? '')) wrong.push('die Version ist keine Nummer wie 1.0');
  for (const [key, on] of [['PCFeatureApple', features.apple], ['PCFeaturePush', features.push], ['PCFeatureLinks', features.links]]) {
    if (info[key] !== yes(on)) wrong.push(`${key} steht auf ${info[key] ?? 'nichts'}, nicht auf ${yes(on)}`);
  }
  return wrong;
}

/** Rights that belong to a switch; without it they must not be in the signature. */
const SWITCHED = ['aps-environment', 'com.apple.developer.applesignin', 'com.apple.developer.associated-domains'];

/**
 * What the signature allows has to match the switches: nothing missing, nothing of a switch that is off.
 * @param {Record<string, any>} rights the signed entitlements
 * @param {{ bundleId: string, team: string, features: { apple: boolean, push: boolean, links: boolean, host: string } }} wanted
 */
export function entitlementProblems(rights, { bundleId, team, features }) {
  const wanted = {
    'application-identifier': `${team}.${bundleId}`,
    'com.apple.developer.team-identifier': team,
    'get-task-allow': false,
    'beta-reports-active': true,
    ...(features.push ? { 'aps-environment': 'production' } : {}),
    ...(features.apple ? { 'com.apple.developer.applesignin': ['Default'] } : {}),
    ...(features.links ? { 'com.apple.developer.associated-domains': [`applinks:${features.host}`] } : {}),
  };
  return [
    ...Object.entries(wanted).filter(([key, value]) => JSON.stringify(rights[key]) !== JSON.stringify(value)).map(([key]) => `${key} fehlt in der Signatur oder ist anders`),
    ...SWITCHED.filter((key) => key in rights && !(key in wanted)).map((key) => `${key} ist in der Signatur, obwohl der Schalter aus ist`),
  ];
}

/**
 * @param {string} app folder App.app
 * @param {{ server: string } & Parameters<typeof infoProblems>[1]} wanted
 */
export function appProblems(app, { server, ...wanted }) {
  const pages = path.join(app, 'public');
  const settings = path.join(app, 'capacitor.config.json');
  const remote = fs.existsSync(settings) ? JSON.parse(fs.readFileSync(settings, 'utf8')).server : 'missing';
  return [
    ...infoProblems(readPlist(path.join(app, 'Info.plist')), wanted),
    ...pageProblems(pages, server),
    ...(remote ? ['capacitor.config.json fehlt oder lädt die Seiten von woanders (server)'] : []),
  ];
}
