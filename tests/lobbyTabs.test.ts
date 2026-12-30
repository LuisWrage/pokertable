import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LOBBY_VIEWS, PAGE_VIEWS, PLAY_VIEWS, type LobbyView } from '../src/components/lobby/lobbyState';
import LobbyTabs from '../src/components/lobby/LobbyTabs';

const tabs = (view: LobbyView) => renderToStaticMarkup(createElement(LobbyTabs, { view, onNavigate: () => undefined, playView: 'casual' }));
/** `data-qa` of every destination that is marked as open. */
const open = (html: string) => [...html.matchAll(/aria-current="page" data-qa="([^"]+)"/g)].map((m) => m[1]);

describe('destinations at the foot of the phone', () => {
  it('parts the one navigation into the two ways to play and the pages that are read', () => {
    expect(PLAY_VIEWS.map((v) => v.id)).toEqual(['casual', 'competitive']);
    expect([...PLAY_VIEWS, ...PAGE_VIEWS]).toEqual(LOBBY_VIEWS);
  });

  it('shows Spielen and the three pages, in this order', () => {
    const html = tabs('casual');
    expect([...html.matchAll(/data-qa="((?:tab|mode)-[^"]+)"/g)].map((m) => m[1])).toEqual(['tab-play', 'mode-challenges', 'mode-rangliste', 'mode-shop']);
    expect([...html.matchAll(/<span>([^<]+)<\/span>/g)].map((m) => m[1])).toEqual(['Spielen', 'Challenges', 'Rangliste', 'Atelier']);
    expect(html).toContain('aria-label="Bereiche"');
  });

  it('keeps Spielen open on both ways to play', () => {
    for (const view of ['casual', 'competitive'] as const) expect(open(tabs(view)), view).toEqual(['tab-play']);
  });

  it('marks the open page, and nothing on the pages that belong to the player', () => {
    for (const v of PAGE_VIEWS) expect(open(tabs(v.id)), v.id).toEqual([`mode-${v.id}`]);
    for (const view of ['freunde', 'konto'] as const) expect(open(tabs(view)), view).toEqual([]);
  });
});
