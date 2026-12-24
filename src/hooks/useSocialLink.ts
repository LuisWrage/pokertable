import { useEffect, useEffectEvent, useRef, useSyncExternalStore } from 'react';
import { useAccount } from '../account/accountStore';
import { createTable } from '../components/lobby/createTable';
import { DEFAULT_SETUP } from '../components/lobby/tableSetup';
import { comeToPlay } from '../room/arrival';
import { social, useSocial } from '../social/socialStore';
import type { Navigate } from './useRoute';

/** To the table of the party, and onto a seat there. */
export function goToParty(table: string, navigate: Navigate): void {
  comeToPlay(table);
  navigate(`/room/${table}`);
}

const seesPage = () => document.visibilityState === 'visible';
const onSight = (fn: () => void) => {
  document.addEventListener('visibilitychange', fn);
  return () => document.removeEventListener('visibilitychange', fn);
};

/**
 * The page's connection to friends, wherever somebody is: open while they are signed in. In the lobby the party is
 * followed to its table without another tap, and an accepted challenge opens its own table for two.
 */
export function useSocialLink(atTable: boolean, navigate: Navigate): void {
  const { status } = useAccount();
  const { party } = useSocial();
  const visible = useSyncExternalStore(onSight, seesPage);

  useEffect(() => {
    if (status === 'signed-in') social.start();
    else if (status === 'guest' || status === 'off') social.stop();
  }, [status]);
  useEffect(() => social.at(atTable ? 'table' : 'lobby'), [atTable]);

  const follow = useEffectEvent((table: string) => {
    if (!atTable && seesPage()) goToParty(table, navigate);
  });
  useEffect(() => social.onNote((note) => { if (note.table) follow(note.table); }), []);

  const opening = useRef(false);
  const duel = !!party?.duel && party.leads && !party.table && party.members.length === 2 && party.members.every((m) => !m.asked);
  const openDuel = useEffectEvent(async () => {
    if (opening.current) return;
    opening.current = true;
    const code = await createTable({ ...DEFAULT_SETUP, seats: 2 });
    opening.current = false;
    goToParty(code, navigate);
  });
  useEffect(() => {
    if (duel && !atTable && visible) void openDuel();
  }, [duel, atTable, visible]);
}
