/** What friends, parties and player windows say, in German. */
import type { Rivalry } from '../../shared/social/rivalry';
import { germanHandLabel } from '../../shared/utils/handNames';
import type { CardCode } from '../../shared/types/protocol';
import { fmtInt } from '../../shared/utils/format';
import { getHeroHandHighlight } from '../../shared/utils/handHighlight';
import type { Career } from '../../shared/social/career';
import type { SocialProblem } from './socialStore';
import type { Friend, Party, PartyInvite, Presence, SocialNote } from '../../shared/social/types';

/** "48 %" for everybody, however little there is to count, so that windows can be compared line by line. */
export function shareText(part: number, of: number): string {
  return of === 0 ? 'Noch keine' : `${Math.round((part / of) * 100)} %`;
}

export interface Figure {
  label: string;
  /** Numbers in it are set in the mono face. */
  value: string;
  /** What the word means, for whoever rests on it. */
  title?: string;
}

/** The lines of a player window, the best hand aside. */
export function figuresOf(c: Career): Figure[] {
  return [
    { label: 'Hände gespielt', value: fmtInt(c.hands) },
    { label: 'Hände gewonnen', value: shareText(c.won, c.hands) },
    { label: 'Eingestiegen', value: shareText(c.played, c.hands), title: 'So oft waren vor dem Flop freiwillig Chips im Pot' },
    { label: 'Showdown gewonnen', value: shareText(c.showdownsWon, c.showdowns) },
    { label: 'Gute Folds', value: shareText(c.goodFolds, c.folds), title: 'Nach dem Flop weggelegt, und die Hand hätte wirklich verloren' },
    { label: 'Größter Pot', value: c.potBb ? `${fmtInt(c.potBb)} BB` : 'Noch keiner' },
  ];
}

/** How it stands between you and a friend. Nothing before the first hand together. */
export function rivalryOf({ hands, won, lost, potBb, potMine }: Rivalry): Figure[] {
  if (!hands) return [];
  return [
    { label: 'Hände zusammen', value: fmtInt(hands) },
    { label: 'Davon gewinnst du', value: shareText(won, won + lost), title: 'Nur Hände, in denen ihr beide mitgegangen seid und einer von euch gewonnen hat' },
    { label: 'Größter Pot', value: potBb ? `${fmtInt(potBb)} BB ${potMine ? 'an dich' : 'gegen dich'}` : 'Noch keiner' },
  ];
}

export function handName(cards: readonly CardCode[]): string {
  return germanHandLabel(getHeroHandHighlight(cards.slice(0, 2), cards.slice(2))?.label ?? '');
}

export const PRESENCE: Record<Presence, string> = { online: 'Online', table: 'Spielt gerade', offline: 'Offline' };

/** One word for what a friend is up to. A Competitive table is named, because nobody can look on there. */
export const stateWord = ({ presence, plays, busy }: Friend): string =>
  presence !== 'table' ? (busy ? 'Hat gerade keine Zeit' : PRESENCE[presence]) : plays === 'ranked' ? 'Spielt Competitive' : PRESENCE.table;

/** The green point: online with a free moment, or at a table. The word beside it is `stateWord`. */
export const isHere = ({ presence, busy }: Friend): boolean => presence === 'table' || (presence === 'online' && !busy);

/** "Mina", "Mina und Jo", "Mina, Jo und Li". */
export function listNames(names: readonly string[]): string {
  return names.length < 2 ? names[0] ?? '' : `${names.slice(0, -1).join(', ')} und ${names.at(-1)}`;
}

/** Whoever is free first, then who has no time or plays, then the rest; by name in between. */
export function sortFriends(friends: readonly Friend[]): Friend[] {
  const place = ({ presence, busy }: Friend) => (presence === 'offline' ? 3 : presence === 'table' ? 2 : busy ? 1 : 0);
  return [...friends].sort((a, b) => place(a) - place(b) || a.name.localeCompare(b.name, 'de'));
}

/** Everybody who said yes, without you. */
export const companionsOf = (party: Party | null): string[] => party?.members.filter((m) => !m.you && !m.asked).map((m) => m.name) ?? [];

export function noteText({ kind, name }: SocialNote): string {
  switch (kind) {
    case 'friend-yes': return `${name} und du seid jetzt befreundet`;
    case 'friend-no': return `${name} hat deine Anfrage abgelehnt`;
    case 'party-yes': return `${name} ist dabei`;
    case 'party-no': return `${name} hat gerade keine Zeit`;
    case 'party-left': return `${name} hat die Party verlassen`;
    case 'party-table': return `${name} hat einen Tisch für euch`;
  }
}

export function inviteText({ from, names, table, duel }: PartyInvite): string {
  if (duel) return `${from} fordert dich heraus, eins gegen eins`;
  const others = names.filter((n) => n !== from);
  const party = others.length ? `${from} lädt dich ein, ${listNames(others)} ${others.length === 1 ? 'ist' : 'sind'} auch dabei` : `${from} lädt dich ein`;
  return table && !others.length ? `${from} lädt dich an den Tisch ein` : party;
}

export function problemText(problem: SocialProblem, name: string): string {
  switch (problem) {
    case 'AWAY': return `${name} ist gerade nicht frei`;
    case 'BUSY': return `${name} hat gerade keine Zeit`;
    case 'FULL': return 'Hier ist kein Platz mehr frei';
    case 'REFUSED': return `${name} hat deine Anfrage abgelehnt`;
    case 'NOBODY': return `${name} hat kein Konto`;
    case 'NOT_PLAYING': return `${name} sitzt gerade an keinem Tisch`;
    case 'NOT_THERE': return 'Setz dich zuerst an den Tisch';
    case 'GONE': return 'Das hat sich schon erledigt';
    case 'RATE_LIMITED': return 'Das waren gerade viele Anfragen. Versuch es später noch einmal.';
    case 'UNREACHABLE': return 'Keine Antwort vom Server. Versuch es gleich noch einmal.';
    default: return 'Versuch es gleich noch einmal.';
  }
}
