import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..');
const text = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');
/** The scripts are plain JavaScript that runs without a build. */
const script = (name: string) => import(pathToFileURL(path.join(ROOT, 'scripts/ios', `${name}.mjs`)).href);

const { SETTINGS, problems, features } = await script('settings');
const { nextBuildNumber, highestBuild } = await script('buildnumber');
const { wrongStart, notGreen } = await script('gate');
const { redact, trimLog } = await script('tools');
const { pageProblems, publicSite } = await script('pages');
const { infoProblems, entitlementProblems } = await script('app');
const { signedProject, exportOptions, profileProblems } = await script('release');
const { busyLines, chooseIphone, testProblem } = await script('simulator');
const { isWantedXcode } = await script('toolchain');

/** A workflow as its lines, without comments; `block` cuts out everything indented below a line. */
function workflow(file: string) {
  const lines = text(`.github/workflows/${file}`).split('\n').filter((line) => !/^\s*#/.test(line));
  const block = (head: string) => {
    const at = lines.findIndex((line) => line.trim() === head);
    if (at < 0) return '';
    const depth = lines[at].search(/\S/);
    const end = lines.findIndex((line, i) => i > at && line.trim() !== '' && line.search(/\S/) <= depth);
    return lines.slice(at, end < 0 ? undefined : end).join('\n');
  };
  /** The steps of a job, each as one piece of text. */
  const steps = (job: string) => block(`${job}:`).split(/^ {6}- /m).slice(1);
  return { all: lines.join('\n'), block, steps };
}

const rsa = (bits = 2048) => generateKeyPairSync('rsa', { modulusLength: bits, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs1', format: 'pem' } }).privateKey;
const ec = () => generateKeyPairSync('ec', { namedCurve: 'P-256', publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } }).privateKey;
const complete = {
  IOS_BUNDLE_ID: 'de.muster.poker', APPLE_TEAM_ID: 'ABCDE12345', IOS_APP_ID: '6700000001',
  APP_STORE_CONNECT_KEY_IDENTIFIER: 'ABCDEF1234', APP_STORE_CONNECT_ISSUER_ID: '11111111-2222-3333-4444-555555555555',
  APP_STORE_CONNECT_PRIVATE_KEY: ec(), CERTIFICATE_PRIVATE_KEY: rsa(),
};

describe('both workflows', () => {
  for (const file of ['ios.yml', 'ios-testflight.yml', 'ios-datei.yml']) {
    it(`${file} uses other people's actions only at an exact commit, and never for a foreign pull request`, () => {
      const { all } = workflow(file);
      const used = [...all.matchAll(/uses: (\S+)/g)].map((m) => m[1]);
      expect(used.length).toBeGreaterThan(1);
      for (const action of used) expect(action).toMatch(/^actions\/[a-z-]+@[0-9a-f]{40}$/);
      expect(all).not.toMatch(/pull_request|workflow_run|repository_dispatch|schedule:/);
      expect(all).not.toMatch(/: write|write-all/);
      expect(all.match(/persist-credentials: false/g)?.length).toBe(used.filter((action) => action.startsWith('actions/checkout@')).length);
    });

    it(`${file} hides no failure in a pipe, and names the exact Xcode`, () => {
      const { all } = workflow(file);
      expect(all).not.toMatch(/continue-on-error|\|\| true|run: \S.*\|/);
      expect(all).toContain('DEVELOPER_DIR: /Applications/Xcode_26.6.app/Contents/Developer');
      // Only runners that cost nothing for a public repository.
      const runners = [...all.matchAll(/^ {4}runs-on: (.+)$/gm)].map((m) => m[1]);
      expect(runners.some((runner) => runner.includes('macos-26'))).toBe(true);
      for (const runner of runners) expect(['ubuntu-latest', 'macos-26', "${{ inputs.mac || 'macos-26' }}", "${{ inputs.mac || 'macos-26-intel' }}"]).toContain(runner);
      expect(all).not.toMatch(/options:(?!.*\[macos-26, macos-26-intel\])|^[^#]*(?:-large|-xlarge)/m);
      for (const job of all.split(/^ {4}runs-on: /m).slice(1)) expect(job).toMatch(/^ {4}timeout-minutes: \d+$/m);
    });

    it(`${file} starts only scripts that exist`, () => {
      const started = [...workflow(file).all.matchAll(/node (scripts\/\S+\.mjs)/g)].map((m) => m[1]);
      expect(started.length).toBeGreaterThan(0);
      for (const name of started) expect(fs.existsSync(path.join(ROOT, name)), name).toBe(true);
    });
  }
});

describe('the check on every push', () => {
  const { all, block, steps } = workflow('ios.yml');

  it('has no secrets, may only read and stops for a newer push', () => {
    expect(all).not.toMatch(/secrets\.|secrets\[|environment:|toJSON\(/);
    expect(block('permissions:').trim().split('\n').map((l) => l.trim())).toEqual(['permissions:', 'contents: read']);
    expect(block('concurrency:')).toContain('cancel-in-progress: true');
    expect(block('push:')).not.toContain('branches');
  });

  it('starts for everything the app is made of, and the paths exist', () => {
    const paths = block('paths:').split('\n').slice(1).map((line) => line.trim().replace(/^- /, ''));
    for (const needed of ['ios/**', 'src/**', 'shared/**', 'worker/**', 'party/**', 'migrations/**', 'package-lock.json', 'vite.config.ts', 'capacitor.config.ts']) expect(paths).toContain(needed);
    for (const one of paths) expect(fs.existsSync(path.join(ROOT, one.replace(/\/\*\*$/, ''))), one).toBe(true);
  });

  it('shows compiling, starting and playing as steps of their own', () => {
    const order = steps('simulator').flatMap((step) => /simulator\.mjs (\w+)/.exec(step)?.[1] ?? []);
    expect(order).toEqual(['device', 'compile', 'start', 'network', 'show']);
  });

  it('hands out the report only, and only for a few days', () => {
    const uploads = steps('simulator').filter((step) => step.includes('actions/upload-artifact@'));
    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toMatch(/path: \$\{\{ runner\.temp \}\}\/ios-work\/report\n/);
    expect(uploads[0]).toContain('retention-days: 7');
  });
});

describe('the app as a file for the own iPhone', () => {
  const { all, block, steps } = workflow('ios-datei.yml');

  it('has no secrets, may only read and hands out one unsigned file for a few days', () => {
    expect(all).not.toMatch(/secrets\.|secrets\[|environment:|toJSON\(/);
    expect(block('permissions:').trim().split('\n').map((l) => l.trim())).toEqual(['permissions:', 'contents: read']);
    const uploads = steps('file').filter((step) => step.includes('actions/upload-artifact@'));
    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toMatch(/path: \$\{\{ runner\.temp \}\}\/ios-work\/file\/PokerClub\.ipa\n/);
    expect(uploads[0]).toContain('retention-days: 7');
  });

  it('is no test run in the eyes of the gate to TestFlight', () => {
    expect(all).toMatch(/^name: App-Datei$/m);
    expect(fs.readFileSync(path.join(ROOT, 'scripts/ios/gate.mjs'), 'utf8')).not.toContain('ios-datei');
  });
});

describe('the way to TestFlight', () => {
  const { all, block, steps } = workflow('ios-testflight.yml');
  const release = steps('release');

  it('starts by hand only, on main only, and takes nothing but the one switch', () => {
    expect(block('on:').split('\n').filter((line) => /^ {2}\S/.test(line))).toEqual(['  workflow_dispatch:']);
    expect(block('inputs:').split('\n').filter((line) => /^ {6}\S/.test(line))).toEqual(['      einrichten:']);
    expect(block('einrichten:')).toMatch(/type: boolean[\s\S]*default: false/);
    expect(all).not.toMatch(/\bref:/);
    expect(block('release:')).toMatch(/^ {4}if: github\.ref == 'refs\/heads\/main' && !github\.event\.repository\.fork$/m);
  });

  it('waits for the gate and for the protected environment, and is never cut off', () => {
    expect(block('pages:')).toMatch(/^ {4}needs: gate$/m);
    expect(block('release:')).toMatch(/^ {4}needs: pages$/m);
    expect(block('release:')).toMatch(/^ {4}environment: ios-testflight$/m);
    expect(block('gate:')).not.toMatch(/environment:|secrets\./);
    expect(block('concurrency:')).toContain('cancel-in-progress: false');
  });

  it('gives a secret only to the steps that need it, after everything others have written has run', () => {
    const withSecret = release.map((step) => /secrets\.\w+ \}\}/.test(step));
    const first = withSecret.indexOf(true);
    expect(first).toBeGreaterThan(release.findIndex((step) => step.includes('npm ci')));
    expect(first).toBeGreaterThan(release.findIndex((step) => step.includes('pip install')));
    for (const step of release.filter((_, i) => withSecret[i])) expect(step).toMatch(/release\.mjs (?:signing|number|upload)/);
    expect(release.filter((step) => step.includes('secrets.CERTIFICATE_PRIVATE_KEY }}')).every((step) => step.includes('release.mjs signing'))).toBe(true);
    expect(block('release:').split('steps:')[0]).not.toContain('secrets.');
    expect(all.match(/npm ci.*/g)).toEqual(['npm ci --ignore-scripts', 'npm ci --ignore-scripts']);
    expect(all).not.toMatch(/actions\/cache|cache: npm/);
    expect(block('release:')).not.toContain('upload-artifact');
  });

  it('builds the pages on a machine without keys, and only those pages go over to the one that signs', () => {
    expect(block('pages:')).not.toMatch(/environment:|secrets\.|vars\./);
    expect(block('release:')).not.toMatch(/pages\.mjs|vite|npm run|npx/);
    expect(text('scripts/ios/toolchain.mjs')).not.toContain('npx');
    const upload = steps('pages').filter((step) => step.includes('actions/upload-artifact@'));
    expect(upload).toHaveLength(1);
    expect(upload[0]).toMatch(/path: \|\n\s+ios\/App\/App\/public\n\s+ios\/App\/App\/capacitor\.config\.json\n\s+ios\/App\/App\/config\.xml\n/);
    expect(release.filter((step) => step.includes('actions/download-artifact@'))).toHaveLength(1);
  });

  it('makes new signing files only with the switch, and always cleans up', () => {
    const creating = release.filter((step) => step.includes('--create'));
    expect(creating).toHaveLength(1);
    expect(creating[0]).toContain('if: ${{ inputs.einrichten }}');
    for (const word of ['number', 'archive', 'verify', 'upload']) expect(release.find((step) => step.includes(`release.mjs ${word}`))).toContain('if: ${{ !inputs.einrichten }}');
    expect(release.at(-1)).toMatch(/if: always\(\)\n\s+run: node scripts\/ios\/release\.mjs clean/);
    const order = release.flatMap((step) => /release\.mjs (\w+)/.exec(step)?.[1] ?? []);
    expect(order).toEqual(['signing', 'signing', 'number', 'archive', 'verify', 'upload', 'clean']);
  });

  it('asks for no review, no group, no store and revokes nothing', () => {
    const source = text('scripts/ios/release.mjs');
    expect(source).not.toMatch(/'--(?:testflight|app-store|beta-group|delete-stale-profiles)'|submit-to|'(?:-t|-a)'|certificates', 'delete|revoke'/);
    expect(source).toContain('testFlightInternalTestingOnly: true');
    expect(source).toContain("'--altool-retries', '1'");
  });

  it('installs the signing tools by checksum', () => {
    const wanted = text('scripts/ios/codemagic.txt').split('\n').filter((line) => /^[a-z]/i.test(line));
    expect(wanted).toContain('codemagic-cli-tools==0.73.4 \\');
    for (const line of wanted) expect(line).toMatch(/^[\w.-]+==[\w.]+ \\$/);
    expect(all).toContain('--require-hashes');
  });
});

describe('settings', () => {
  it('stand with the same names in the workflow, and with their kind and all of them in the guide', () => {
    const { all } = workflow('ios-testflight.yml');
    const guide = text('docs/ios/TESTFLIGHT.md');
    for (const { name, kind } of SETTINGS) {
      expect(all).toContain(`${kind === 'secret' ? 'secrets' : 'vars'}.${name}`);
      expect(guide.split('\n').filter((line) => line.startsWith(`| \`${name}\` | ${kind === 'secret' ? 'Secret' : 'Variable'} |`)), name).toHaveLength(1);
    }
    const known = SETTINGS.map((s: { name: string }) => s.name);
    for (const [, name] of all.matchAll(/(?:secrets|vars)\.(\w+)/g)) expect(known).toContain(name);
  });

  it('are fine when complete, the switches may be missing', () => {
    expect(problems(complete)).toEqual([]);
    expect(problems({ ...complete, PC_FEATURE_PUSH: 'YES', PC_FEATURE_LINKS: 'YES', PC_LINK_HOST: 'poker.example.org' })).toEqual([]);
    expect(problems({ ...complete, CERTIFICATE_PRIVATE_KEY: complete.CERTIFICATE_PRIVATE_KEY.replace(/\n/g, '\r\n') })).toEqual([]);
  });

  it('are refused one by one when they are missing or empty', () => {
    for (const name of Object.keys(complete)) {
      expect(problems({ ...complete, [name]: undefined })).toEqual([expect.stringMatching(new RegExp(`^${name} fehlt`))]);
      expect(problems({ ...complete, [name]: '  ' })).toHaveLength(1);
    }
    expect(problems({})).toHaveLength(Object.keys(complete).length);
  });

  it('are refused when they have the wrong shape', () => {
    const wrong: Array<[string, string]> = [
      ['IOS_BUNDLE_ID', 'app.pokerclub.test'], ['IOS_BUNDLE_ID', 'com.example.poker'], ['IOS_BUNDLE_ID', 'poker'], ['IOS_BUNDLE_ID', 'de.muster.*'],
      ['APPLE_TEAM_ID', 'abcde12345'], ['APPLE_TEAM_ID', 'ABCDE1234'], ['IOS_APP_ID', 'de.muster.poker'], ['PC_FEATURE_PUSH', 'yes'], ['PC_FEATURE_APPLE', 'true'],
      ['PC_LINK_HOST', 'https://poker.example.org'], ['PC_LINK_HOST', 'localhost'], ['APP_STORE_CONNECT_ISSUER_ID', '123'],
      ['APP_STORE_CONNECT_PRIVATE_KEY', complete.CERTIFICATE_PRIVATE_KEY], ['CERTIFICATE_PRIVATE_KEY', complete.APP_STORE_CONNECT_PRIVATE_KEY],
      ['CERTIFICATE_PRIVATE_KEY', rsa(1024)], ['CERTIFICATE_PRIVATE_KEY', complete.CERTIFICATE_PRIVATE_KEY.slice(0, 300)],
    ];
    for (const [name, value] of wrong) expect(problems({ ...complete, [name]: value }), `${name}=${value.slice(0, 30)}`).toEqual([expect.stringMatching(new RegExp(`^${name} hat nicht die richtige Form`))]);
  });

  it('are checked by the script without showing a value', () => {
    const run = (env: Record<string, string>, ...args: string[]) => spawnSync(process.execPath, ['scripts/ios/preflight.mjs', ...args], { cwd: ROOT, encoding: 'utf8', env: { PATH: process.env.PATH, ...env } });
    expect(run(complete).status).toBe(0);
    const refused = run({ ...complete, APPLE_TEAM_ID: 'geheim-1', CERTIFICATE_PRIVATE_KEY: 'geheim-2' });
    expect(refused.status).toBe(1);
    expect(refused.stderr).toMatch(/APPLE_TEAM_ID[\s\S]*CERTIFICATE_PRIVATE_KEY/);
    for (const value of ['geheim-1', 'geheim-2', ...Object.values(complete)]) expect(refused.stdout + refused.stderr).not.toContain(value);

    const { IOS_BUNDLE_ID, APPLE_TEAM_ID, IOS_APP_ID } = complete;
    const there = { IOS_BUNDLE_ID, APPLE_TEAM_ID, IOS_APP_ID, APP_STORE_CONNECT_KEY_IDENTIFIER_IS_SET: 'true', APP_STORE_CONNECT_ISSUER_ID_IS_SET: 'true', APP_STORE_CONNECT_PRIVATE_KEY_IS_SET: 'true' };
    expect(run({ ...there, CERTIFICATE_PRIVATE_KEY_IS_SET: 'true' }, '--presence').status).toBe(0);
    const early = run({ ...there, CERTIFICATE_PRIVATE_KEY_IS_SET: 'false' }, '--presence');
    expect([early.status, early.stderr.includes('CERTIFICATE_PRIVATE_KEY fehlt')]).toEqual([1, true]);
  });

  it('switch on only what says YES, links lead to the site unless another host is named', () => {
    const site = publicSite();
    expect(features({}, site)).toEqual({ apple: false, push: false, links: false, host: new URL(site).hostname });
    expect(features({ PC_FEATURE_LINKS: 'YES', PC_FEATURE_PUSH: 'NO', PC_LINK_HOST: 'poker.example.org' }, site)).toEqual({ apple: false, push: false, links: true, host: 'poker.example.org' });
    expect(text('ios/features.xcconfig')).toContain(`PC_LINK_HOST = ${new URL(site).hostname}`);
    for (const name of ['PC_FEATURE_APPLE', 'PC_FEATURE_PUSH', 'PC_FEATURE_LINKS']) expect(text('ios/features.xcconfig')).toMatch(new RegExp(`^${name} = NO$`, 'm'));
  });
});

describe('build number', () => {
  it('is the number of the run, or one more than the highest at Apple', () => {
    expect(nextBuildNumber(3, null)).toBe(3);
    expect(nextBuildNumber('12', '7')).toBe(12);
    expect(nextBuildNumber(12, '12')).toBe(13);
    expect(nextBuildNumber(2, '40')).toBe(41);
  });

  it('never guesses', () => {
    expect(highestBuild('\n')).toBeNull();
    expect(highestBuild('41\n')).toBe('41');
    for (const odd of ['', '0', '1.2', 'abc', undefined]) expect(() => nextBuildNumber(odd, null)).toThrow();
    expect(() => nextBuildNumber(3, '1.4.2')).toThrow();
  });
});

describe('the gate', () => {
  const run = (more = {}) => ({ head_sha: 'a', event: 'push', status: 'completed', conclusion: 'success', run_number: 5, head_repository: { full_name: 'l/p' }, ...more });

  it('opens by hand on main only', () => {
    expect(wrongStart({ GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/main' })).toBeNull();
    expect(wrongStart({ GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main' })).not.toBeNull();
    expect(wrongStart({ GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/other' })).not.toBeNull();
    expect(wrongStart({ GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/tags/main' })).not.toBeNull();
  });

  it('believes only the newest finished run of this very commit in this repository', () => {
    expect(notGreen([run()], 'a', 'l/p')).toBeNull();
    expect(notGreen([], 'a', 'l/p')).not.toBeNull();
    expect(notGreen([run({ head_sha: 'b' })], 'a', 'l/p')).not.toBeNull();
    expect(notGreen([run({ event: 'pull_request' })], 'a', 'l/p')).not.toBeNull();
    expect(notGreen([run({ head_repository: { full_name: 'x/p' } })], 'a', 'l/p')).not.toBeNull();
    expect(notGreen([run({ status: 'in_progress', conclusion: null })], 'a', 'l/p')).toBe('läuft noch');
    expect(notGreen([run(), run({ run_number: 6, conclusion: 'failure' })], 'a', 'l/p')).toBe('nicht bestanden');
    expect(notGreen([run({ conclusion: 'cancelled' }), run({ run_number: 6 })], 'a', 'l/p')).toBeNull();
  });
});

describe('logs', () => {
  it('lose names, keys, tokens and mail addresses', () => {
    const cleaned = redact([
      'Signing Identity: "Apple Distribution: Max Muster (ABCDE12345)"', complete.CERTIFICATE_PRIVATE_KEY, 'max.muster@example.org',
      'Bearer eyJhbGciOi.eyJpc3MiOi.c2lnbmF0dXI', '/Users/max/work/App.swift:3:1: error: broken',
    ].join('\n'));
    expect(cleaned).not.toMatch(/Muster|muster|max|BEGIN|eyJ/);
    expect(cleaned).toContain('~/work/App.swift:3:1: error: broken');
  });

  it('keep every error and the end', () => {
    const long = ['App.swift:1: error: first', ...Array.from({ length: 2000 }, (_, i) => `line ${i}`), '** BUILD FAILED **'].join('\n');
    const short = trimLog(long, 100);
    expect(short.split('\n').length).toBeLessThanOrEqual(101);
    expect(short).toMatch(/^App\.swift:1: error: first\n…[\s\S]*\*\* BUILD FAILED \*\*$/);
    expect(trimLog('a\nb')).toBe('a\nb');
  });

  it('stop a step when its program fails', () => {
    const source = `const { run } = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'scripts/ios/tools.mjs')).href)}); run(process.execPath, ['-e', 'console.log("some output"); process.exit(65)'], { log: 'broken' }); console.log('went on');`;
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ios-delivery-'));
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', source], { encoding: 'utf8', env: { ...process.env, IOS_WORK: work } });
    expect([result.status, result.stdout.includes('went on'), fs.readFileSync(path.join(work, 'report/broken.txt'), 'utf8').trim()]).toEqual([1, false, 'some output']);
    fs.rmSync(work, { recursive: true });
  });
});

describe('the pages inside the app', () => {
  const site = 'https://poker.example.org';
  function pages({ server = site, more = '', css = true } = {}) {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ios-pages-'));
    fs.mkdirSync(path.join(folder, 'assets'));
    fs.writeFileSync(path.join(folder, 'index.html'), `<meta content="default-src &#39;self&#39;; connect-src &#39;self&#39; ${server} ${server.replace(/^http/, 'ws')}; object-src &#39;none&#39;"><script type="module" src="/assets/a.js"></script><link rel="stylesheet" href="/assets/a.css">`);
    fs.writeFileSync(path.join(folder, 'assets/a.js'), `const s="${server}";${more}`);
    if (css) fs.writeFileSync(path.join(folder, 'assets/a.css'), 'a{}');
    const wrong = pageProblems(folder, site);
    fs.rmSync(folder, { recursive: true });
    return wrong;
  }

  it('are whole and know only the public server', () => {
    expect(pages()).toEqual([]);
    // A library may ask whether it runs at home; that is no address.
    expect(pages({ more: 'h.startsWith("localhost:")' })).toEqual([]);
    expect(pages({ css: false })).toEqual(['/assets/a.css fehlt']);
    expect(pages({ server: 'http://localhost:8787' }).length).toBeGreaterThan(0);
    expect(pages({ more: 'fetch("http://localhost:8787/x")' })).toHaveLength(1);
    expect(pageProblems(path.join(os.tmpdir(), 'nothing-here'), site)).toEqual(['index.html fehlt']);
  });
});

describe('the finished app', () => {
  const off = { apple: false, push: false, links: false, host: 'poker.example.org' };
  const info = { CFBundleIdentifier: 'de.muster.poker', CFBundleVersion: '12', CFBundleShortVersionString: '1.0', PCFeatureApple: 'NO', PCFeaturePush: 'NO', PCFeatureLinks: 'NO' };
  const wanted = { bundleId: 'de.muster.poker', team: 'ABCDE12345', build: 12, features: off };
  const rights = { 'application-identifier': 'ABCDE12345.de.muster.poker', 'com.apple.developer.team-identifier': 'ABCDE12345', 'get-task-allow': false, 'beta-reports-active': true };

  it('has the right name, number and network rules', () => {
    expect(infoProblems(info, wanted)).toEqual([]);
    expect(infoProblems({ ...info, NSAppTransportSecurity: { NSAllowsLocalNetworking: true } }, wanted)).toHaveLength(1);
    expect(infoProblems({ ...info, CFBundleIdentifier: 'app.pokerclub.test', CFBundleVersion: '1', PCFeaturePush: 'YES' }, wanted)).toHaveLength(3);
  });

  it('may do exactly what is switched on', () => {
    expect(entitlementProblems(rights, wanted)).toEqual([]);
    expect(entitlementProblems({ ...rights, 'aps-environment': 'production' }, wanted)).toHaveLength(1);
    expect(entitlementProblems({ ...rights, 'get-task-allow': true }, wanted)).toHaveLength(1);
    const all = { ...wanted, features: { ...off, apple: true, push: true, links: true } };
    expect(entitlementProblems(rights, all)).toHaveLength(3);
    expect(entitlementProblems({ ...rights, 'aps-environment': 'development', 'com.apple.developer.applesignin': ['Default'], 'com.apple.developer.associated-domains': ['applinks:poker.example.org'] }, all)).toHaveLength(1);
  });

  it('is signed only with a profile that fits', () => {
    const now = Date.UTC(2027, 0, 1);
    const profile = { team: 'ABCDE12345', expires: now + 1, devices: false, rights };
    expect(profileProblems(profile, wanted, now)).toEqual([]);
    expect(profileProblems({ ...profile, expires: now }, wanted, now)).toHaveLength(1);
    expect(profileProblems({ ...profile, devices: true, team: 'ZZZZZ99999' }, wanted, now)).toHaveLength(2);
    expect(profileProblems(profile, { ...wanted, features: { ...off, push: true, apple: true, links: true } }, now)).toHaveLength(3);
  });

  it('gets its identity in the app target alone', () => {
    const before = text('ios/App/App.xcodeproj/project.pbxproj');
    const after = signedProject(before, { bundleId: 'de.muster.poker', team: 'ABCDE12345', profile: 'Poker 1', identity: 'AB12' });
    expect(after.match(/PRODUCT_BUNDLE_IDENTIFIER = de\.muster\.poker;/g)).toHaveLength(2);
    expect(after).not.toContain('PRODUCT_BUNDLE_IDENTIFIER = app.pokerclub.test;');
    expect(after.match(/PRODUCT_BUNDLE_IDENTIFIER = app\.pokerclub\.test\./g)).toEqual(before.match(/PRODUCT_BUNDLE_IDENTIFIER = app\.pokerclub\.test\./g));
    expect(after.match(/PROVISIONING_PROFILE_SPECIFIER = "Poker 1";/g)).toHaveLength(2);
    expect(after.match(/[{}();]/g)?.filter((c: string) => c !== ';').join('')).toBe(before.match(/[{}();]/g)?.filter((c) => c !== ';').join(''));
    expect(() => signedProject('nothing', { bundleId: 'x', team: 'x', profile: 'x', identity: 'x' })).toThrow();
  });

  it('is packed for internal testing only', () => {
    const plist = exportOptions({ bundleId: 'de.muster.poker', team: 'ABCDE12345', profile: 'A & B', identity: 'AB12' });
    expect(plist).toMatch(/<key>testFlightInternalTestingOnly<\/key>\s*<true\/>/);
    expect(plist).toMatch(/<key>destination<\/key>\s*<string>export<\/string>/);
    expect(plist).toContain('<string>A &amp; B</string>');
  });
});

describe('the simulator', () => {
  const phone = (name: string, isAvailable = true) => ({ name, udid: `id-${name}`, isAvailable });

  it('is a plain iPhone of the newest iOS that is there', () => {
    const runtime = 'com.apple.CoreSimulator.SimRuntime.';
    const devices = {
      [`${runtime}iOS-26-2`]: [phone('iPhone 17')], [`${runtime}iOS-26-10`]: [phone('iPad mini'), phone('iPhone 17 Pro'), phone('iPhone 17')],
      [`${runtime}iOS-27-0`]: [phone('iPhone 18', false)], [`${runtime}watchOS-30-0`]: [phone('Apple Watch')],
    };
    expect(chooseIphone({ devices })).toEqual({ udid: 'id-iPhone 17', name: 'iPhone 17', ios: '26.10' });
    expect(chooseIphone({ devices: { [`${runtime}iOS-26-5`]: [phone('iPhone Air')] } })?.name).toBe('iPhone Air');
    expect(chooseIphone({ devices: {} })).toBeNull();
  });

  it('names what kept the Mac busy, one line per look', () => {
    const look = (load: string) => `Processes: 500 total, 4 running
2026/12/26 18:15:0${load[0]}
Load Avg: ${load}, 40.00, 20.00
CPU usage: 60.5% user, 30.1% sys, 9.4% idle

COMMAND          %CPU  MEM
com.apple.WebKit 187.6 210M+
kernel_task      20.1  12M
`;
    expect(busyLines(look('1.50') + look('8.25'))).toEqual([
      '18:15:01 Last 1.50, frei 9.4%: com.apple.WebKit 188 % 210M+, kernel_task 20 % 12M',
      '18:15:08 Last 8.25, frei 9.4%: com.apple.WebKit 188 % 210M+, kernel_task 20 % 12M',
    ]);
    expect(busyLines('')).toEqual([]);
  });

  it('proves nothing without a test that ran', () => {
    expect(testProblem({ result: 'Passed', passedTests: 2, failedTests: 0, skippedTests: 0 })).toBeNull();
    expect(testProblem({ result: 'Passed', passedTests: 0 })).toBe('kein Test ist gelaufen');
    expect(testProblem({ result: 'Passed', passedTests: 1, skippedTests: 1 })).toBe('1 übersprungen');
    expect(testProblem({ result: 'Failed', passedTests: 1, failedTests: 1 })).toBe('1 nicht bestanden');
    expect(testProblem({})).not.toBeNull();
  });

  it('runs with the exact Xcode only', () => {
    expect(isWantedXcode('Xcode 26.6\nBuild version 17F113')).toBe(true);
    expect(isWantedXcode('Xcode 26.6.1\nBuild version 1')).toBe(false);
    expect(isWantedXcode('Xcode 26.5\nBuild version 17F42')).toBe(false);
  });
});
