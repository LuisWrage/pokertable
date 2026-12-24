import { SEASON_CAST } from '../shared/competitive/seasonField';
import { balancing } from './config/balancing.config';

/**
 * Names for bots and simulated players (luis, 2026-12-18).
 *
 * Two kinds of names:
 * - The ROSTER: recurring "players", the REGULARS and everybody in the season field. Each has an own rhythm, numbers and
 *   a rank (party/social/persona.ts) and sits at one table at a time: the MatchDirectory leases the name to one room
 *   (party/matchmaking/regularLeases.ts).
 * - Generated names: every other bot gets a fresh random name from generateBotName. They are built from parts plus
 *   random letters and digits, so the space holds millions of names and the same one is seen only rarely.
 *
 * The four buckets in balancing.profiles.names keep their meaning and weight as name styles for the generator:
 * first names, mood handles, real-name handles and poker handles. Every name is at most 18 characters.
 */

export const MAX_BOT_NAME_LENGTH = 18;

export type NameRng = () => number;

/** The recurring cast. Keys are lowercase and unique; never more than 18 characters. */
export const REGULARS: readonly string[] = [
  // configured examples stay part of the cast
  ...balancing.profiles.names.flatMap(b => b.examples),
  'Kenji', 'Hana', 'Ren', 'Yuki', 'Nico', 'Greta', 'Hannes', 'Merle', 'Oskar', 'Smilla', 'Tarek', 'Selin',
  'Magnus', 'Ayla', 'Juri', 'Frieda', 'Lasse', 'Ines', 'Arvid', 'Femke', 'Kalle', 'Mailin', 'Enno', 'Yara',
  'abendrot', 'nachtfalter', 'kintsugi', 'tanuki', 'zedernholz', 'ginkgo', 'leuchtturm', 'polarstern',
  'wolkenbruch', 'bernstein', 'kardamom', 'stillwasser', 'nebelfuchs', 'kupferfalke', 'mondkranich',
  'tuschepinsel', 'regenreiher', 'salzwiese', 'heidekraut', 'fjordblau',
  'sam.k', 'lars_n', 'toni.s', 'nora_m', 'jens.hh', 'eva_koeln', 'ben.n', 'yannick.b', 'steffi.ms',
  'basti_ruhr', 'katha.ffm', 'domi_92', 'flo.hro', 'svenja_kiel', 'mehmet.b', 'rike_dd', 'olli.wien',
  'andi_muc', 'vero.zh', 'nils_95',
  'turncall', 'checkback', 'flophaus', 'gutshot', 'overpair', 'acehigh', 'potodds', 'setmine',
  'riverrat', 'tiltfrei', 'deepstack', 'nutflush', 'suitedkid', 'bluffbaron', 'straddle_s', 'blindhai',
  'Aiko', 'Bruno', 'Chiara', 'Dorian', 'Edda', 'Fritz', 'Gesa', 'Hendrik', 'Ilka', 'Jasper', 'Konrad', 'Liv',
  'Mads', 'Nuri', 'Ottilie', 'Piet', 'Rasmus', 'Svea', 'Tjark', 'Una', 'Vito', 'Wilma', 'Zeno', 'Esra',
  'Haruto', 'Sakura', 'Riku', 'Mei', 'Shun', 'Yuna',
  'glutfuchs', 'frostreiher', 'tauwind', 'herbstlicht', 'aschekater', 'zimtotter', 'quittenmus', 'yuzuregen',
  'sumiwolke', 'eisenmoos', 'koilaterne', 'stillereiher', 'nordwindtee', 'matchamond',
  'leon.hb', 'clara_ol', 'finn.88', 'hannah_s', 'malte.sh', 'jule_fr', 'elias.os', 'mia_93', 'jan.hro',
  'ida_wue', 'mats.kiel', 'emma_rgb', 'keks_89', 'hummel.ms', 'spatz_04',
  'potcommitted', 'icecold_ak', 'runitwice', 'pocketfives', 'floppedset', 'checkraise_c', 'minraise',
  'ante_up', 'coolerkid', 'riverlord', 'bubbleboy', 'hijackhans',
].filter((n, i, all) => all.findIndex(x => x.toLowerCase() === n.toLowerCase()) === i);

const byKey = new Map([...REGULARS, ...SEASON_CAST].map((n) => [n.toLowerCase(), n]));

export const ROSTER: readonly string[] = [...byKey.values()];

export function isRegularName(name: string): boolean {
  return byKey.has(name.normalize('NFKC').toLowerCase());
}

/** Shape every bot name has (regular or generated). Used by tests and by nothing that decides visibility. */
export function isBotName(name: string): boolean {
  return isRegularName(name) || /^[A-Za-z0-9._]{2,18}$/.test(name);
}

// ----- generator parts -----

const FIRST = [
  'Kaito', 'Nori', 'Taro', 'Daiki', 'Lea', 'Jonah', 'Max', 'Aiko', 'Akira', 'Emi', 'Haruto', 'Mei', 'Riku',
  'Sakura', 'Shun', 'Tomo', 'Yuna', 'Kana', 'Sota', 'Anton', 'Bela', 'Carla', 'Dario', 'Elif', 'Emil', 'Fiete',
  'Ida', 'Ilyas', 'Jakob', 'Janne', 'Johanna', 'Kaya', 'Leni', 'Linus', 'Lotta', 'Malte', 'Marlene', 'Mats',
  'Milan', 'Mira', 'Noah', 'Ole', 'Paula', 'Pia', 'Rosa', 'Ruben', 'Theo', 'Tilda', 'Valentin', 'Vincent',
  'Wanda', 'Zoe', 'Bastian', 'Cem', 'Deniz', 'Fabio', 'Gianna', 'Hugo', 'Jules', 'Kian', 'Livia', 'Luca',
  'Nele', 'Philine', 'Quentin', 'Rasmus', 'Svea', 'Timo', 'Ute', 'Vito', 'Wiebke', 'Xaver', 'Zara', 'Amara',
  'Bodhi', 'Chiara', 'Dilan', 'Esra', 'Finja', 'Goran', 'Henrike', 'Iris', 'Jasper', 'Katja', 'Levin',
  'Niklas', 'Orla', 'Piet', 'Raffa', 'Sanna', 'Ulla', 'Veit', 'Wilma', 'Yusuf', 'Zeno', 'Britta', 'Dana',
  'Eske', 'Gesa', 'Hendrik', 'Ilka', 'Jorin', 'Liv', 'Mads', 'Nuri', 'Ottilie', 'Pepe', 'Aaron', 'Berit',
  'Clara', 'David', 'Edda', 'Fritz', 'Hanne', 'Igor', 'Jette', 'Konrad', 'Lina', 'Mika', 'Nina', 'Olga',
  'Pavel', 'Romy', 'Stina', 'Tjark', 'Una', 'Wolf', 'Yasmin', 'Asja', 'Bruno', 'Carlos', 'Dorian', 'Elena',
];
const ONSET = ['b', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'm', 'n', 'p', 'r', 's', 't', 'v', 'w', 'z', 'br', 'kr',
  'st', 'tr', 'fl', 'gr', 'sh', 'ch', 'th', 'ky', 'ny', 'ry', 'sv', 'mal', 'kai', 'ren', 'lo'];
const VOWEL = ['a', 'e', 'i', 'o', 'u', 'a', 'e', 'i', 'o', 'a', 'ei', 'au', 'ia'];
const CODA = ['', '', '', '', 'n', 'r', 'l', 's', 'k', 'm', 't', 'x', 'nd', 'rk', 'ls'];
const MOOD_ADJ = [
  'still', 'stumm', 'kalt', 'warm', 'leise', 'dunkel', 'hell', 'wild', 'alt', 'neu', 'blau', 'grau', 'roh',
  'sanft', 'tief', 'nord', 'sued', 'ost', 'west', 'mond', 'nacht', 'nebel', 'regen', 'schnee', 'salz', 'tusche',
  'zimt', 'kupfer', 'silber', 'gold', 'moos', 'eisen', 'holz', 'glut', 'asche', 'sand', 'frost', 'tau', 'herbst',
  'midnight', 'silent', 'lucky', 'velvet', 'paper', 'copper', 'amber', 'cold', 'lazy', 'quiet', 'pale',
];
const MOOD_NOUN = [
  'fuchs', 'falke', 'rabe', 'kranich', 'wolf', 'luchs', 'otter', 'dachs', 'reiher', 'eule', 'hase', 'kater',
  'see', 'fluss', 'bach', 'wald', 'tal', 'berg', 'stein', 'dorn', 'blatt', 'zweig', 'licht', 'feuer', 'wind',
  'welle', 'tee', 'tinte', 'pinsel', 'laterne', 'garten', 'pfad', 'hafen', 'kai', 'moth', 'heron', 'tide',
  'ember', 'harbor', 'lantern', 'raven', 'fern', 'koi', 'yuzu', 'matcha', 'sencha', 'sumi', 'origami',
];
const HANDLE_FIRST = [
  'daniel', 'lena', 'julian', 'sam', 'lars', 'toni', 'nora', 'jens', 'eva', 'ben', 'yannick', 'anna', 'felix',
  'sarah', 'tim', 'laura', 'jonas', 'marie', 'paul', 'lisa', 'moritz', 'sophie', 'kevin', 'julia', 'tobias',
  'katha', 'flo', 'basti', 'steffi', 'chris', 'alex', 'domi', 'andi', 'manu', 'nils', 'svenja', 'robin', 'kim',
  'deniz', 'mehmet', 'ana', 'luka', 'marco', 'nina', 'olli', 'pascal', 'rike', 'sven', 'tina', 'vero', 'jan',
  'leon', 'emma', 'mia', 'finn', 'luis', 'hannah', 'elias', 'clara', 'ole', 'malte', 'ida', 'mats', 'jule',
  'fuchs', 'wolle', 'kruemel', 'baer', 'spatz', 'hummel', 'keks', 'pilz', 'socke', 'motte',
];
const CITY = ['hh', 'b', 'muc', 'koeln', 'ffm', 'ka', 'hro', 'dd', 'le', 'ms', 'ruhr', 'kiel', 'bonn', 'graz', 'wien',
  'zh', 'brm', 'h', 'n', 'ac', 'fr', 'hd', 'lu', 'ma', 'ol', 'os', 'rgb', 'ul', 'wue', 'bs', 'ge', 'do', 'du'];
const POKER_PRE = ['river', 'turn', 'flop', 'pocket', 'suited', 'nut', 'set', 'blind', 'button', 'kicker', 'chip',
  'stack', 'bluff', 'value', 'check', 'shove', 'fold', 'raise', 'allin', 'pot', 'ante', 'muck', 'gutshot', 'cooler'];
const POKER_POST = ['rat', 'king', 'queen', 'hai', 'fisch', 'meister', 'lord', 'wizard', 'jaeger', 'dieb', 'baron',
  'kid', 'ninja', 'monk', 'fuchs', 'bandit', 'pilot', 'doc', 'fan', 'boss', 'joe', 'hero', 'magic', 'machine'];

const LETTERS = 'abcdefghijklmnoprstuvwz';
const BLOCKED = /nazi|hitler|fick|fuck|porn|sex|anal|hure|nigg|kkk|ss_|sieg|heil|arsch|cunt|dick|cock|penis|vagin|rape|kill|tod_/;

const pick = <T>(values: readonly T[], rng: NameRng): T => values[Math.min(values.length - 1, Math.floor(rng() * values.length))]!;
const int = (lo: number, hi: number, rng: NameRng) => lo + Math.min(hi - lo, Math.floor(rng() * (hi - lo + 1)));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const letter = (rng: NameRng) => pick(LETTERS.split(''), rng);
const digits = (rng: NameRng) => (rng() < 0.5 ? String(int(70, 99, rng)).padStart(2, '0')
  : rng() < 0.5 ? String(int(0, 9, rng)) + String(int(0, 9, rng)) : String(int(100, 9999, rng)));

function invented(rng: NameRng): string {
  let s = '';
  const syllables = int(2, 3, rng);
  for (let i = 0; i < syllables; i++) s += pick(ONSET, rng) + pick(VOWEL, rng) + (i === syllables - 1 ? pick(CODA, rng) : '');
  return s.slice(0, 8);
}

/** One random name per style; styles follow the bucket weights of balancing.profiles.names. */
const STYLES: Array<(rng: NameRng) => string> = [
  rng => {
    const made = rng() < 0.45;
    const base = made ? cap(invented(rng)) : pick(FIRST, rng);
    const r = rng();
    // A plain real first name would repeat; only invented ones may stand alone.
    return made && r < 0.4 ? base : r < 0.65 ? `${base}_${letter(rng).toUpperCase()}` : r < 0.85 ? base + digits(rng) : `${base}.${letter(rng)}`;
  },
  rng => {
    const base = rng() < 0.75 ? pick(MOOD_ADJ, rng) + pick(MOOD_NOUN, rng) : invented(rng);
    return rng() < 0.35 ? base : base + (rng() < 0.5 ? digits(rng) : `_${letter(rng)}${letter(rng)}`);
  },
  rng => {
    const first = rng() < 0.25 ? invented(rng).slice(0, 6) : pick(HANDLE_FIRST, rng);
    const sep = rng() < 0.5 ? '.' : '_';
    const r = rng();
    const tail = r < 0.3 ? letter(rng) : r < 0.55 ? pick(CITY, rng) : r < 0.85 ? digits(rng) : letter(rng) + digits(rng);
    return rng() < 0.15 ? first + tail.replace(/[a-z]/g, '') + String(int(1, 9, rng)) : first + sep + tail;
  },
  rng => {
    const base = pick(POKER_PRE, rng) + (rng() < 0.6 ? pick(POKER_POST, rng) : `_${letter(rng)}`);
    return rng() < 0.3 ? base : base + digits(rng);
  },
];
const STYLE_WEIGHTS = balancing.profiles.names.map(b => b.weight);

function rawName(rng: NameRng): string {
  let target = rng() * STYLE_WEIGHTS.reduce((a, b) => a + b, 0);
  let style = STYLES.length - 1;
  for (let i = 0; i < STYLES.length; i++) if ((target -= STYLE_WEIGHTS[i]!) < 0) { style = i; break; }
  return STYLES[style]!(rng);
}

/**
 * A fresh random name that is no regular, passes the word filter and is free by `isTaken` (called with the
 * lowercase key). A rng that keeps returning the same value still ends with a unique name via letter suffixes.
 */
export function generateBotName(rng: NameRng, isTaken: (key: string) => boolean = () => false): string {
  let last = 'gast';
  for (let attempt = 0; attempt < 32; attempt++) {
    const name = rawName(rng);
    if (name.length < 3 || name.length > MAX_BOT_NAME_LENGTH || BLOCKED.test(name.toLowerCase())) continue;
    last = name;
    if (!isRegularName(name) && !isTaken(name.toLowerCase())) return name;
  }
  const stem = last.slice(0, 10);
  for (let k = 0; ; k++) {
    let n = k, suffix = '';
    do { suffix = String.fromCharCode(97 + n % 26) + suffix; n = Math.floor(n / 26) - 1; } while (n >= 0);
    const candidate = `${stem}_${suffix}`;
    if (!isRegularName(candidate) && !isTaken(candidate.toLowerCase())) return candidate;
  }
}
