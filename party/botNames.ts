import { balancing } from './config/balancing.config';

export const nameGroups = balancing.profiles.names.map((bucket, index) => ({
  weight: bucket.weight,
  names: [...bucket.examples, ...[
    ['Kenji', 'Hana', 'Ren', 'Kaito', 'Nori', 'Taro', 'Yuki', 'Daiki', 'Lea', 'Jonah', 'Max', 'Nico'],
    ['abendrot', 'feder', 'laurel', 'holzweg', 'sumi', 'kimchi', 'moos', 'morgenrot', 'atlas'],
    ['sam.k', 'lars_n', 'toni.s', 'nora_m', 'jens.hh', 'eva_koeln', 'ben.n', 'yannick.b'],
    ['turncall', 'checkback', 'button', 'limp_in', 'flophaus', 'gutshot', 'overpair', 'acehigh'],
  ][index]],
}));

export const BOT_NAMES = nameGroups.flatMap(g => g.names);
