import { useEffect, useEffectEvent, useRef } from 'react';
import { useAccount } from '../account/accountStore';
import { createTable } from '../components/lobby/createTable';
import { DEFAULT_SETUP } from '../components/lobby/tableSetup';
import { comeToPlay, comeToWatch } from '../room/arrival';
import { social, useSocial, type SocialProblem } from '../social/socialStore';
import { isPageVisible, usePageVisible } from './usePageVisible';
import type { Navigate } from './useRoute';

/** To the table of the party, and onto a seat there. */
export function goToParty(table: string, navigate: Navigate): void {
  comeToPlay(table);
  navigate(`/room/${table}`);
}

/** To the table of a friend, to look on. A free chair there is one tap away. */
export function watchFriend(id: string, navigate: Navigate): Promise<SocialProblem | null> {
  return social.watch(id, (table) => {
    comeToWatch(table);
    navigate(`/room/${table}`);
  });
}

/**
 * The page's connection to friends, wherever somebody is: open while they are signed in. In the lobby the party is
 * followed to its table without another tap, and an accepted challenge opens its own table for two.
 */
export function useSocialLink(atTable: boolean, navigate: Navigate): void {
  const { status } = useAccount();
  const { party } = useSocial();
  const visible = usePageVisible();

  useEffect(() => {
    if (status === 'signed-in') social.start();
    else if (status === 'guest' || status === 'off') social.stop();
  }, [status]);
  useEffect(() => social.at(atTable ? 'table' : 'lobby'), [atTable]);

  const follow = useEffectEvent((table: string) => {
    if (!atTable && isPageVisible()) goToParty(table, navigate);
  });
  useEffect(() => social.onNote((note) => { if (note.table) follow(note.table); }), []);

  /** Every accepted challenge opens one table: whoever comes back to the lobby is not sent away again. */
  const openedFor = useRef<string | null>(null);
  const duel = !!party?.duel && party.leads && !party.table && party.members.length === 2 && party.members.every((m) => !m.asked);
  const openDuel = useEffectEvent(async () => {
    const rival = party!.members.find((m) => !m.you)!.id;
    if (openedFor.current === rival) return;
    openedFor.current = rival;
    const code = await createTable({ ...DEFAULT_SETUP, seats: 2 });
    if (social.get().party?.members.some((m) => m.id === rival)) goToParty(code, navigate);
  });
  useEffect(() => {
    if (duel && !atTable && visible) void openDuel();
  }, [duel, atTable, visible]);
}
