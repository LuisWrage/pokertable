#!/usr/bin/env node
/**
 * Studio foley generation + mastering for the poker table.
 *
 *   node scripts/generate-sounds.mjs                  generate missing clips, master, verify
 *   node scripts/generate-sounds.mjs --force          regenerate every clip (spends credits)
 *   node scripts/generate-sounds.mjs --only=chip-raise,tomato-splat --force
 *   node scripts/generate-sounds.mjs --only=timer-tick --influence=0.9 --force
 *   node scripts/generate-sounds.mjs --master-only    re-master tmp/sfx-raw/*.mp3, no API calls
 *   node scripts/generate-sounds.mjs --verify-only    only check public/assets/audio
 *
 * The key is read from process.env.ELEVENLABS_API_KEY or a local .env (gitignored). Never commit it.
 * Raw takes land in tmp/sfx-raw/ (gitignored); mastered mono MP3s in public/assets/audio/<id>.mp3.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW_DIR = path.join(ROOT, 'tmp', 'sfx-raw');
const OUT_DIR = path.join(ROOT, 'public', 'assets', 'audio');
const ENDPOINT = 'https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128';
const MODEL_ID = 'eleven_text_to_sound_v3';
const GAP_MS = 350;

/**
 * id, requested duration (s), prompt_influence, prompt.
 * Mastering knobs (TRIM): `gate` = onset threshold in dB below the clip's peak (clicks use a tight
 * gate so the main transient, not pre-noise, lands at 0 ms), `maxSec` = hard length cap.
 */
const TRIM_DEFAULT = { gate: 30, maxSec: undefined };
const TRIM = {
  'card-deal-1': { gate: 22 },
  'card-deal-2': { gate: 22, maxSec: 0.32 },
  'card-flip-1': { gate: 22 },
  'card-flip-2': { gate: 22 },
  'chip-single': { gate: 22 },
  'chip-bet-1': { gate: 22 },
  'chip-bet-2': { gate: 22, maxSec: 0.45 },
  'check-tap-1': { gate: 20 },
  'check-tap-2': { gate: 20 },
  'dealer-move': { gate: 22, maxSec: 0.32 },
  'timer-tick': { gate: 20, maxSec: 0.16 },
  'sticker-pop': { gate: 24, maxSec: 0.45 },
  'sticker-angry': { gate: 24, maxSec: 0.45 },
  'ui-switch': { gate: 18, maxSec: 0.14 },
  'slider-tick': { gate: 18, maxSec: 0.12 },
};

export const SOUNDS = [
  ['card-deal-1', 0.5, 0.7, 'Close-mic dry studio foley of a single thick linen playing card sliding briskly across taut wool poker table felt, crisp subtle paper swoosh, no reverb, no background noise'],
  ['card-deal-2', 0.5, 0.55, 'Close-mic dry studio foley of one textured playing card flicked smoothly onto felt poker cloth, light crisp paper slide, clean studio recording, no reverb'],
  ['card-flip-1', 0.5, 0.7, 'Close-mic dry studio foley of flipping a stiff playing card face up on a felt poker table, crisp paper snap followed by soft felt landing, no background noise'],
  ['card-flip-2', 0.5, 0.55, 'Close-mic dry foley of turning over a playing card cleanly onto wool poker felt, snappy delicate paper flick, clean intimate studio recording'],
  ['card-fold', 0.7, 0.65, 'Close-mic dry foley of two playing cards tossed face down flipping once and landing softly on wool poker table felt, gentle crisp paper whoosh and muted felt thud'],
  ['card-toss', 0.6, 0.65, 'Close-mic dry foley of casually tossing two playing cards forward face up onto a felt poker table, confident crisp card slide and soft landing, no reverb'],
  ['chip-single', 0.5, 0.75, 'Close-mic dry studio foley of a single heavy matte ceramic poker chip dropped gently onto felt, clean muted ceramic clack, intimate and tactile, no background noise'],
  ['chip-bet-1', 0.6, 0.7, 'Close-mic dry studio foley of three heavy ceramic poker chips clinking cleanly together as they are placed into a pot on wool felt, solid tactile clack, no casino ambience'],
  ['chip-bet-2', 0.6, 0.55, 'Close-mic dry foley of a small stack of four clay poker chips set down neatly on felt, crisp authentic ceramic click, clean dry recording'],
  ['chip-raise', 0.8, 0.7, 'Close-mic dry studio foley of a hefty stack of six heavy clay ceramic poker chips dropped decisively onto a felt poker table, rich confident cascading clack, no reverb'],
  ['chip-allin', 1.2, 0.7, 'Close-mic dry studio foley of a tall stack of heavy ceramic poker chips pushed firmly across wool felt in an all-in bet, weighted felt slide with rich ceramic clatter settling at the end'],
  ['chip-pot-win', 1.3, 0.65, 'Close-mic dry studio foley of sweeping a generous pile of heavy ceramic poker chips smoothly across wool felt toward the winner, satisfying rich cascading chip clink and soft felt rustle'],
  ['check-tap-1', 0.6, 0.75, 'Close-mic dry studio foley of two quick relaxed knuckle taps on a solid wooden poker table rail, warm hollow double knock tok-tok, authentic poker check, no reverb'],
  ['check-tap-2', 0.6, 0.6, 'Close-mic dry foley of two light rhythmic finger taps on felt-covered wood table to check in poker, subtle warm muted double tap, clean recording'],
  ['dealer-move', 0.5, 0.75, 'Close-mic dry studio foley of a single heavy acrylic dealer puck sliding briefly and settling on poker felt, subtle muted click, ultra clean'],
  ['timer-tick', 0.5, 0.8, 'Single ultra clean dry mechanical wristwatch tick, crisp subtle precision click, minimalist countdown cue, no reverb'],
  ['win-hero', 1.2, 0.65, 'Subtle refined luxury UI victory cue, two warm soft Rhodes electric piano and muted vibraphone notes ascending gently in a calm major interval, classy intimate private club feel, no arcade bells'],
  ['sticker-pop', 0.6, 0.75, 'Bright happy reward UI sound for sending an emoji reaction, quick sparkly upward two-note pluck pop with a soft glassy bell shimmer, cheerful satisfying dopamine feel, clean and crisp, instant attack, short tail, no reverb wash'],
  ['sticker-angry', 0.6, 0.75, 'Short abstract angry UI sound for sending a furious emoji reaction, gritty detuned synth growl that bends sharply downward with a distorted buzzy snarl, frustrated madness, tense and dissonant, crisp instant attack, short tail, no voice, no reverb wash'],
  ['tomato-throw', 0.6, 0.7, 'Quick humorous light air whoosh of a small soft object thrown in an arc through the air, clean dry studio foley'],
  ['tomato-splat', 0.7, 0.75, 'Crisp comedic wet ripe tomato splat hitting a solid surface cleanly, punchy juicy squish impact with short tail, studio foley, funny but not overly loud or gross'],
  ['ui-switch', 0.5, 0.8, 'Ultra subtle precision tactile mechanical micro-switch click, refined Apple-like haptic toggle tick, dry and quiet'],
  ['slider-tick', 0.5, 0.8, 'Tiny soft precision rotary dial detent tick, ultra quiet muted mechanical notch sound, clean tactile UI feedback'],
].map(([id, duration, influence, prompt]) => ({ id, duration, influence, prompt, ...TRIM_DEFAULT, ...(TRIM[id] ?? {}) }));

/** Tones made by ffmpeg itself, without a recording: `wave` is its aevalsrc expression over t (s). */
export const TONES = [
  // Own turn: a low, round pulse. It swells in 35 ms instead of being struck and is gone after 0.3 s.
  { id: 'turn-chime', duration: 0.3, wave: '0.75*(sin(2*PI*262*t)+0.25*sin(2*PI*524*t))*min(1,t/0.035)*exp(-t/0.075)' },
];

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];

const force = flag('force');
const masterOnly = flag('master-only');
const verifyOnly = flag('verify-only');
const onlyIds = option('only')?.split(',').map((s) => s.trim()).filter(Boolean);
const influenceOverride = option('influence') !== undefined ? Number(option('influence')) : undefined;

function loadKey() {
  if (process.env.ELEVENLABS_API_KEY) return process.env.ELEVENLABS_API_KEY.trim();
  const envFile = path.join(ROOT, '.env');
  if (!fs.existsSync(envFile)) return '';
  const line = fs.readFileSync(envFile, 'utf8').split(/\r?\n/).find((l) => /^\s*ELEVENLABS_API_KEY\s*=/.test(l));
  return line ? line.split('=').slice(1).join('=').trim().replace(/^['"]|['"]$/g, '') : '';
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function hasFfmpeg() {
  return spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
}

function probeDuration(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  const d = Number.parseFloat(r.stdout);
  return Number.isFinite(d) ? d : null;
}

async function generate(sound, key) {
  const body = JSON.stringify({
    model_id: MODEL_ID,
    text: sound.prompt,
    duration_seconds: sound.duration,
    prompt_influence: influenceOverride ?? sound.influence,
    loop: false,
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
        body,
      });
      if (res.status === 429 && attempt === 0) {
        console.warn(`  ${sound.id}: HTTP 429, retrying in 2s`);
        await sleep(2000);
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      if (attempt === 0 && !(err instanceof Error && err.message.startsWith('HTTP '))) {
        console.warn(`  ${sound.id}: network error (${err.message}), retrying in 2s`);
        await sleep(2000);
        continue;
      }
      throw err;
    }
  }
  throw new Error('unreachable');
}

/**
 * Trim leading silence so the transient sits at 0 ms, cap the length, add a click-free fade-out,
 * normalise loudness and write a small mono 44.1 kHz MP3.
 */
function peakDb(file) {
  const r = spawnSync('ffmpeg', ['-v', 'info', '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = /max_volume:\s*(-?[\d.]+) dB/.exec(r.stderr ?? '');
  return m ? Number.parseFloat(m[1]) : 0;
}

function master(sound, rawFile, outFile) {
  const maxSec = sound.maxSec ?? sound.duration;
  const fadeSec = 0.035;
  // Some takes come back very quiet (peak around -30 dB). Lift the peak to -1 dB first so the
  // -42 dB gate below is relative to the clip itself, not to full scale.
  const lift = Math.max(0, -1 - peakDb(rawFile));
  const filter = [
    `volume=${lift.toFixed(1)}dB`,
    // onset gate: drop everything before the main transient, keep 3 ms of pre-roll so the attack is whole
    `silenceremove=start_periods=1:start_duration=0:start_threshold=${-1 - sound.gate}dB:start_silence=0.003`,
    'afade=t=in:st=0:d=0.002',
    `atrim=end=${maxSec}`,
    // drop trailing near-silence so short clicks do not carry a dead tail
    'areverse,silenceremove=start_periods=1:start_duration=0:start_threshold=-60dB,areverse',
    'loudnorm=I=-16:TP=-1.5:LRA=7',
    'aresample=44100',
  ].join(',');
  const tmpWav = `${outFile}.tmp.wav`;
  const a = spawnSync('ffmpeg', ['-y', '-v', 'error', '-i', rawFile, '-af', filter, '-ac', '1', tmpWav], { encoding: 'utf8' });
  if (a.status !== 0) throw new Error(`ffmpeg pass 1 failed for ${sound.id}: ${a.stderr}`);
  const len = probeDuration(tmpWav) ?? maxSec;
  const fadeStart = Math.max(0, len - fadeSec);
  const b = spawnSync(
    'ffmpeg',
    ['-y', '-v', 'error', '-i', tmpWav, '-af', `afade=t=out:st=${fadeStart.toFixed(3)}:d=${fadeSec}`, '-ac', '1', '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '96k', outFile],
    { encoding: 'utf8' },
  );
  fs.rmSync(tmpWav, { force: true });
  if (b.status !== 0) throw new Error(`ffmpeg pass 2 failed for ${sound.id}: ${b.stderr}`);
}

function renderTone(tone, outFile) {
  const fadeSec = 0.08;
  const res = spawnSync(
    'ffmpeg',
    ['-y', '-v', 'error', '-f', 'lavfi', '-i', `aevalsrc='${tone.wave}':s=44100:d=${tone.duration}`, '-af', `afade=t=out:st=${tone.duration - fadeSec}:d=${fadeSec}`, '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '96k', outFile],
    { encoding: 'utf8' },
  );
  if (res.status !== 0) throw new Error(`ffmpeg failed for ${tone.id}: ${res.stderr}`);
}

function verify(list) {
  let ok = true;
  let total = 0;
  for (const s of list) {
    const file = path.join(OUT_DIR, `${s.id}.mp3`);
    if (!fs.existsSync(file)) {
      console.error(`  MISSING ${s.id}.mp3`);
      ok = false;
      continue;
    }
    const size = fs.statSync(file).size;
    total += size;
    const dur = probeDuration(file);
    const problems = [];
    if (size <= 1024) problems.push(`only ${size} B`);
    if (dur !== null && (dur < 0.03 || dur > (s.maxSec ?? s.duration) + 0.12)) problems.push(`duration ${dur.toFixed(3)} s`);
    if (problems.length) ok = false;
    console.log(`  ${problems.length ? 'FAIL' : 'ok  '} ${s.id.padEnd(13)} ${(size / 1024).toFixed(1).padStart(5)} KB  ${dur === null ? '?' : dur.toFixed(3)} s ${problems.join(', ')}`);
  }
  console.log(`  total ${(total / 1024).toFixed(1)} KB for ${list.length} files`);
  return ok;
}

async function main() {
  const wanted = (s) => !onlyIds || onlyIds.includes(s.id);
  const list = SOUNDS.filter(wanted);
  const tones = TONES.filter(wanted);
  if (onlyIds) {
    const unknown = onlyIds.filter((id) => ![...SOUNDS, ...TONES].some((s) => s.id === id));
    if (unknown.length) {
      console.error(`Unknown sound id(s): ${unknown.join(', ')}`);
      process.exit(1);
    }
  }
  fs.mkdirSync(RAW_DIR, { recursive: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  if (!verifyOnly) {
    const ffmpeg = hasFfmpeg();
    if (!ffmpeg) console.warn('ffmpeg not found: raw takes are copied unmastered. Install ffmpeg and re-run with --master-only.');

    if (ffmpeg) for (const tone of tones) renderTone(tone, path.join(OUT_DIR, `${tone.id}.mp3`));

    const key = masterOnly ? '' : loadKey();
    if (!masterOnly && list.length && !key) {
      console.error('ELEVENLABS_API_KEY is not set (env or .env). Use --master-only to process existing tmp/sfx-raw takes.');
      process.exit(1);
    }

    let first = true;
    for (const sound of list) {
      const rawFile = path.join(RAW_DIR, `${sound.id}.mp3`);
      const outFile = path.join(OUT_DIR, `${sound.id}.mp3`);
      if (!masterOnly) {
        if (!force && fs.existsSync(outFile)) {
          console.log(`  skip ${sound.id} (exists, use --force)`);
          continue;
        }
        if (!first) await sleep(GAP_MS);
        first = false;
        process.stdout.write(`  generating ${sound.id} ... `);
        const buf = await generate(sound, key);
        fs.writeFileSync(rawFile, buf);
        console.log(`${(buf.length / 1024).toFixed(1)} KB raw`);
      } else if (!fs.existsSync(rawFile)) {
        console.warn(`  no raw take for ${sound.id}, skipping`);
        continue;
      }
      if (ffmpeg) master(sound, rawFile, outFile);
      else fs.copyFileSync(rawFile, outFile);
    }
  }

  console.log('Verifying public/assets/audio:');
  if (!verify([...list, ...tones])) process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
