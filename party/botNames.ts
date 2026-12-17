import { balancing } from './config/balancing.config';

/**
 * Display names for bots and simulated players.
 *
 * The four buckets from balancing.profiles.names keep their weights and their example names; each bucket is
 * widened by combining curated parts, so the pool holds several thousand names that read like people
 * picked them. Every name stays at most 18 characters (the room's MAX_NAME_LENGTH) and unique by
 * lowercase key. The list is finite and deterministic, so BOT_NAMES still enumerates every possible name.
 */

const MAX_LEN = 18;

// Bucket 0: plain first names, mixed origins, sometimes with an initial.
const FIRST = [
  'Kenji', 'Hana', 'Ren', 'Kaito', 'Nori', 'Taro', 'Yuki', 'Daiki', 'Lea', 'Jonah', 'Max', 'Nico',
  'Aiko', 'Akira', 'Emi', 'Haruto', 'Mei', 'Riku', 'Sakura', 'Shun', 'Tomo', 'Yuna', 'Kana', 'Sota',
  'Anton', 'Bela', 'Carla', 'Dario', 'Elif', 'Emil', 'Fiete', 'Frieda', 'Greta', 'Hannes', 'Ida', 'Ilyas',
  'Jakob', 'Janne', 'Johanna', 'Juri', 'Kaya', 'Lasse', 'Leni', 'Linus', 'Lotta', 'Malte', 'Marlene', 'Mats',
  'Merle', 'Milan', 'Mira', 'Noah', 'Ole', 'Paula', 'Pia', 'Rosa', 'Ruben', 'Selin', 'Smilla', 'Theo',
  'Tilda', 'Valentin', 'Vincent', 'Wanda', 'Yara', 'Zoe', 'Ayla', 'Bastian', 'Cem', 'Deniz', 'Enno', 'Fabio',
  'Gianna', 'Hugo', 'Ines', 'Jules', 'Kian', 'Livia', 'Luca', 'Magnus', 'Nele', 'Oskar', 'Philine', 'Quentin',
  'Rasmus', 'Svea', 'Timo', 'Ute', 'Vito', 'Wiebke', 'Xaver', 'Zara', 'Amara', 'Bodhi', 'Chiara', 'Dilan',
  'Esra', 'Finja', 'Goran', 'Henrike', 'Iris', 'Jasper', 'Katja', 'Levin', 'Mailin', 'Niklas', 'Orla', 'Piet',
  'Raffa', 'Sanna', 'Tarek', 'Ulla', 'Veit', 'Wilma', 'Yusuf', 'Zeno', 'Arvid', 'Britta', 'Constantin', 'Dana',
  'Eske', 'Femke', 'Gesa', 'Hendrik', 'Ilka', 'Jorin', 'Kalle', 'Liv', 'Mads', 'Nuri', 'Ottilie', 'Pepe',
];
const INITIALS = 'ABCDEFGHJKLMNPRSTVW'.split('');

// Bucket 1: lowercase mood handles, one word or adjective + noun.
const MOOD_WORDS = [
  'abendrot', 'feder', 'laurel', 'holzweg', 'sumi', 'kimchi', 'moos', 'morgenrot', 'atlas', 'nachtfalter',
  'teeblatt', 'kranich', 'nebelhorn', 'zedernholz', 'yuzu', 'matcha', 'kintsugi', 'origami', 'tanuki', 'koi',
  'ginkgo', 'hagebutte', 'quitte', 'kiesel', 'fjordblau', 'heidekraut', 'leuchtturm', 'polarstern', 'treibsand',
  'wolkenbruch', 'regenpfeifer', 'wildwasser', 'brandung', 'salzwiese', 'bergkiefer', 'kupfer', 'bernstein',
  'zinnober', 'indigo', 'ocker', 'umbra', 'petrol', 'aschgrau', 'lavendel', 'kardamom', 'safran', 'tamarinde',
];
const MOOD_ADJ = [
  'still', 'stumm', 'kalt', 'warm', 'leise', 'dunkel', 'hell', 'wild', 'alt', 'neu', 'blau', 'grau', 'roh',
  'sanft', 'tief', 'nord', 'sued', 'ost', 'west', 'mond', 'nacht', 'nebel', 'regen', 'schnee', 'salz',
  'tusche', 'zimt', 'kupfer', 'silber', 'gold', 'moos', 'eisen', 'holz',
];
const MOOD_NOUN = [
  'fuchs', 'falke', 'rabe', 'kranich', 'wolf', 'luchs', 'otter', 'dachs', 'reiher', 'eule', 'hase', 'kater',
  'see', 'fluss', 'bach', 'wald', 'tal', 'berg', 'stein', 'dorn', 'blatt', 'zweig', 'licht', 'feuer',
  'wind', 'welle', 'tee', 'tinte', 'pinsel', 'laterne', 'garten', 'pfad', 'hafen', 'kai',
];

// Bucket 2: real-name handles, first name + separator + initial, city tag or year.
const HANDLE_FIRST = [
  'daniel', 'lena', 'julian', 'sam', 'lars', 'toni', 'nora', 'jens', 'eva', 'ben', 'yannick', 'anna', 'felix',
  'sarah', 'tim', 'laura', 'jonas', 'marie', 'paul', 'lisa', 'moritz', 'sophie', 'kevin', 'julia', 'tobias',
  'katha', 'flo', 'basti', 'steffi', 'chris', 'alex', 'domi', 'andi', 'manu', 'nils', 'svenja', 'robin',
  'kim', 'deniz', 'mehmet', 'ana', 'luka', 'marco', 'nina', 'olli', 'pascal', 'rike', 'sven', 'tina', 'vero',
];
const HANDLE_TAIL = [
  ...'abcdefghjklmnprstw'.split(''),
  'hh', 'b', 'muc', 'koeln', 'ffm', 'ka', 'hro', 'dd', 'le', 'ms', 'ruhr', 'kiel', 'bonn', 'graz', 'wien', 'zh',
  '87', '89', '90', '91', '92', '93', '94', '95', '96', '97', '98', '99', '01', '03', '04', '07',
];
const HANDLE_SEP = ['.', '_'];
const NICK_YEAR = ['fuchs', 'wolle', 'kruemel', 'baer', 'spatz', 'hummel', 'keks', 'pilz', 'socke', 'motte'];

// Bucket 3: poker-flavoured handles.
const POKER_WORDS = [
  'rivercheck', 'smallblind', 'kicker_k', 'turncall', 'checkback', 'button', 'limp_in', 'flophaus', 'gutshot',
  'overpair', 'acehigh', 'potodds', 'nutflush', 'setmine', 'slowroll', 'tiltfrei', 'deepstack', 'shortstack',
  'cutoff', 'hijack', 'utg_plus1', 'bigblind', 'straddle', 'muck', 'quads', 'boat', 'wheel', 'backdoor',
];
const POKER_PRE = [
  'river', 'turn', 'flop', 'pocket', 'suited', 'nut', 'set', 'blind', 'button', 'kicker', 'chip', 'stack',
  'bluff', 'value', 'check', 'shove', 'fold', 'raise', 'allin', 'pot',
];
const POKER_POST = [
  'rat', 'king', 'queen', 'hai', 'fisch', 'meister', 'lord', 'wizard', 'jaeger', 'dieb', 'baron', 'kid',
  'ninja', 'monk', 'fuchs', 'bandit', 'pilot', 'doc',
];

type Rule = (out: string[]) => void;

const product = (a: readonly string[], b: readonly string[], join = '') => a.flatMap(x => b.map(y => x + join + y));

const RULES: Rule[] = [
  out => {
    out.push(...FIRST);
    out.push(...product(FIRST, INITIALS, '_'));
  },
  out => {
    out.push(...MOOD_WORDS);
    out.push(...product(MOOD_ADJ, MOOD_NOUN).filter(n => !/(.)\1\1/.test(n)));
  },
  out => {
    for (const sep of HANDLE_SEP) out.push(...product(HANDLE_FIRST, HANDLE_TAIL, sep));
    out.push(...product(NICK_YEAR, HANDLE_TAIL.filter(t => /^\d+$/.test(t))));
  },
  out => {
    out.push(...POKER_WORDS);
    out.push(...product(POKER_PRE, POKER_POST).filter(n => !POKER_POST.some(p => POKER_PRE.includes(p) && n === p + p)));
  },
];

function bucket(examples: readonly string[], rule: Rule | undefined, seen: Set<string>): string[] {
  const raw: string[] = [...examples];
  rule?.(raw);
  const names: string[] = [];
  for (const n of raw) {
    const key = n.toLowerCase();
    if (n.length > MAX_LEN || seen.has(key)) continue;
    seen.add(key);
    names.push(n);
  }
  return names;
}

const seen = new Set<string>();
export const nameGroups = balancing.profiles.names.map((b, index) => ({
  weight: b.weight,
  names: bucket(b.examples, RULES[index], seen),
}));

export const BOT_NAMES = nameGroups.flatMap(g => g.names);
