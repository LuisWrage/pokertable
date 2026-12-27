/** A signed-in player with friends, answered inside the page: for pictures and for checks without a server. */
export const SIGNED_IN = { account: { id: 'qa', name: 'Layouttest', loadout: {}, logins: ['google'], createdMs: 0 }, providers: ['google', 'discord'] };

export const CAREER = {
  hands: 1284, won: 197, played: 342, showdowns: 118, showdownsWon: 63, folds: 171, goodFolds: 119, potBb: 214,
  best: { score: 7, cards: ['KH', 'KD', 'KS', '9C', '9D'] },
};
const friend = (id, name, rp, presence, more = {}) => ({ id, name, rp, league: rp && (rp < 300 ? 'bronze' : rp < 800 ? 'silber' : 'gold'), presence, plays: null, busy: false, inParty: false, ...more });
export const FRIENDS = [
  friend('f1', 'Mina', 412, 'online'), friend('f2', 'Kenji', 1180, 'online'), friend('f3', 'Jonas_84', 96, 'online', { busy: true }),
  friend('f4', 'riverqueen', 655, 'table', { plays: 'open' }), friend('f7', 'Sora', 1420, 'table', { plays: 'ranked' }), friend('f5', 'Aylin K.', 240, 'offline'), friend('f6', 'Tobi', null, 'offline'),
];
export const NOBODY = { friends: [], requests: [], asked: [], party: null, invites: [] };
export const member = (id, name, more = {}) => ({ id, name, you: false, leader: false, asked: false, ...more });
export const ME = member('m1', 'Layouttest', { you: true, leader: true });

/**
 * `state`: what the live connection brings (SocialState). `profile`: gets the query of a profile question and returns
 * what differs from an established player. `silent`: the live connection opens and says nothing. The returned object pushes
 * later messages: `live.push({type, ...})`.
 */
export async function mockSocial(page, { state = NOBODY, profile = () => ({}), account = SIGNED_IN, silent = false } = {}) {
  const live = { sockets: [], posts: [], state, push: (message) => live.sockets.forEach((ws) => ws.send(JSON.stringify(message))) };
  await page.route('**/api/account/me', (r) => r.fulfill({ json: account }));
  await page.routeWebSocket('**/api/social/live', (ws) => {
    live.sockets.push(ws);
    ws.onMessage((m) => { if (m === 'ping') ws.send('pong'); });
    if (!silent) ws.send(JSON.stringify({ type: 'state', state: live.state }));
  });
  await page.route('**/api/social/**', (r) => {
    live.posts.push([new URL(r.request().url()).pathname.replace('/api/social/', ''), r.request().postDataJSON()]);
    return r.fulfill({ json: { state: live.state } });
  });
  await page.route('**/api/players/profile?**', (r) => {
    const ask = Object.fromEntries(new URL(r.request().url()).searchParams);
    return r.fulfill({ json: { profile: { name: ask.season ?? 'Kenji', kind: ask.me ? 'you' : 'player', rp: 412, league: 'silber', career: CAREER, here: null, relation: 'none', friendId: null, ...profile(ask) } } });
  });
  return live;
}
