import { describe, expect, it } from 'vitest';
import { plannedTable } from '../src/evening/plannedTable';
import { comingText, toLocalInput, usualStart, whenText } from '../src/evening/words';

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();

describe('when an evening is', () => {
  it('says today, tomorrow, and later the day', () => {
    expect(whenText(at(25, 20), at(25, 0, 5))).toBe('Heute, 20:00 Uhr');
    expect(whenText(at(26, 0, 30), at(25, 23, 50))).toBe('Morgen, 00:30 Uhr');
    expect(whenText(at(29, 19, 45), at(25, 12))).toBe('Dienstag, 29. Dezember, 19:45 Uhr');
  });

  it('offers eight in the evening of tomorrow', () => {
    expect(toLocalInput(usualStart(at(25, 23, 59)))).toBe('2026-12-26T20:00');
  });
});

describe('who comes', () => {
  const of = (coming: string[], you: string | null, seats = 6) => comingText({ coming, seats }, you);
  it('names everybody as long as there is room for it', () => {
    expect(of([], null)).toBe('Noch hat niemand zugesagt.');
    expect(of(['Luis'], 'Luis')).toBe('Bisher bist nur du dabei.');
    expect(of(['Luis'], null)).toBe('Luis ist dabei.');
    expect(of(['Luis', 'Mara'], 'Mara')).toBe('Du und Luis sind dabei.');
    expect(of(['A', 'B', 'C', 'D', 'E'], null)).toBe('A, B, C, D und E sind dabei.');
    expect(of(['A', 'B', 'C', 'D', 'E', 'F'], null)).toBe('A, B, C, D und 2 weitere sind dabei.');
  });
  it('says when more come than the table has stools', () => {
    expect(of(['A', 'B', 'C'], null, 2)).toBe('A, B und C sind dabei. Der Tisch hat 2 Plätze.');
  });
  it('gives you the stool in front and keeps it free until you say yes', () => {
    const evening = { id: 'ABCDEFGH2345', code: 'CLUB-ABC23', startMs: 0, host: 'Luis', seats: 4, sb: 5, bb: 10, stack: 1000, coming: ['Luis', 'Mara'], notComing: [], cancelled: false, mine: false, answer: true };
    expect(plannedTable(evening, 'Mara').seats.map((s) => s?.name)).toEqual(['Mara', 'Luis', undefined, undefined]);
    expect(plannedTable(evening, null).seats.map((s) => s?.name)).toEqual([undefined, 'Luis', 'Mara', undefined]);
  });
});
