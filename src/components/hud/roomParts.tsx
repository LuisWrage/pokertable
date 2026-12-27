/** Parts of the table page that stand on their own: the floor, the window of a player, asking friends over. */
import { useCallback, useEffect, useEffectEvent, useMemo, useState, type ReactNode } from 'react';
import { BACKGROUND_SRC } from '../../../shared/cosmetics/loadout';
import { useAccount } from '../../account/accountStore';
import { useLoadout } from '../../cosmetics/loadoutStore';
import { HERO_CARDS } from '../../croupier/screen';
import type { RoomConnection } from '../../hooks/useRoomConnection';
import { roomUrl } from '../../hooks/useRoute';
import { togglePlayer, type OpenPlayer } from '../../social/openPlayer';
import { social, useSocial } from '../../social/socialStore';
import type { HandLogEntry, KeptHand, PublicTableState } from '../../../shared/types/protocol';
import { copyText } from '../../utils/copyText';
import { ShareHandWindow } from '../replay/ShareHand';
import InviteFriends from '../social/InviteFriends';
import PlayerWindow from '../social/PlayerWindow';
import type { TablePlayers } from '../social/playerContext';

/** A ranked table is found by the server, so nobody brings friends there. */
const PARTY_TABLE = /^(CLUB|CASUAL)-/;
/** What a player needs while the window of somebody is open: the buttons most of all, then the own cards, the top line, the board and the pot. */
const KEEP_CLEAR = [['.m-dock-zone, .kyoto-action-dock, .kyoto-col, .kyoto-pre', 40], [HERO_CARDS, 60], ['.kyoto-turn-text', 40], ['.kyoto-seat.is-hero', 6], ['.m-hud', 1.5], ['.kyoto-board, [data-qa="pot"]', 0.4]] as const;

/** The equipped floor: only in this player's own view, set for the room and cleared on leave. */
export function useWornFloor(): void {
  const floor = useLoadout().background;
  useEffect(() => {
    const root = document.documentElement.style;
    if (floor) root.setProperty('--kyoto-floor', `url('${BACKGROUND_SRC[floor]}')`);
    else root.removeProperty('--kyoto-floor');
    return () => {
      root.removeProperty('--kyoto-floor');
    };
  }, [floor]);
}

/** The window of a player at this table. `closeRanking`: the sheet with the ranking closes, so the window stands at the stool. */
export function usePlayerWindow(roomCode: string, closeRanking: () => void): { tablePlayers: TablePlayers | null; playerWindow: ReactNode } {
  const [player, setPlayer] = useState<OpenPlayer | null>(null);
  const closePlayer = useCallback(() => setPlayer(null), []);
  const accountsOn = !['off', 'loading'].includes(useAccount().status);
  const shownPlayer = player?.id ?? null;
  const tablePlayers = useMemo<TablePlayers | null>(
    () =>
      accountsOn
        ? {
            open: ({ playerId, name }, from) => {
              const sheet = from.closest('.m-ranking');
              const at = (sheet && document.querySelector(`[data-player="${CSS.escape(playerId)}"]`)) ?? from.closest('li') ?? from;
              closeRanking();
              setPlayer((now) => togglePlayer(now, { id: playerId, who: { table: roomCode, player: playerId }, name, anchor: at.getBoundingClientRect() }));
            },
            shown: shownPlayer,
          }
        : null,
    [accountsOn, roomCode, shownPlayer, closeRanking],
  );
  const playerWindow = player && <PlayerWindow key={player.id} {...player} onClose={closePlayer} keepClear={KEEP_CLEAR} />;
  return { tablePlayers, playerWindow };
}

/** Asking others over: the list of friends, or the copied link for a player without friends. */
export function useInvites(inviteCode: string): { invite: (from: HTMLElement) => void; inviteCopied: boolean; inviteFriends: ReactNode } {
  const [inviteCopied, setInviteCopied] = useState(false);
  const copyInvite = useCallback(() => {
    void copyText(roomUrl(inviteCode)).then((ok) => {
      if (!ok) return;
      setInviteCopied(true);
      window.setTimeout(() => setInviteCopied(false), 1800);
    });
  }, [inviteCode]);
  const { friends } = useSocial();
  /** Where the button is that opened the list of friends. */
  const [invitesFrom, setInvitesFrom] = useState<DOMRect | null>(null);
  const closeInvites = useCallback(() => setInvitesFrom(null), []);
  const invite = friends.length > 0
    ? (from: HTMLElement) => {
        const box = from.getBoundingClientRect();
        setInvitesFrom((open) => (open ? null : box));
      }
    : copyInvite;
  const inviteFriends = invitesFrom && <InviteFriends table={inviteCode} anchor={invitesFrom} keepClear={KEEP_CLEAR} copied={inviteCopied} onCopy={copyInvite} onClose={closeInvites} />;
  return { invite, inviteCopied, inviteFriends };
}

/** Sharing the hand that just ended. The window stays when the next hand begins, the button does not. */
export function useShareHand({ state, handMoment, shareHand }: RoomConnection) {
  const [asked, setAsked] = useState<{ hand: KeptHand; log: HandLogEntry | null; anchor: DOMRect } | null>(null);
  const close = useCallback(() => setAsked(null), []);
  // Cards shown meanwhile change what the link would show.
  const hand = asked && (handMoment?.handId === asked.hand.handId ? handMoment : asked.hand);
  const lastLog = state?.lastHandLog ?? null;
  /** What the table saw of this hand. The next hand to end has a log of its own. */
  const log = asked && (lastLog?.handId === asked.hand.handId ? lastLog : asked.log);
  return {
    /** The result stands on the table and is one worth sharing. */
    offers: (shown: PublicTableState | null) => !!shown && !!handMoment && shown.handId === handMoment.handId && shown.lastHandLog?.handId === handMoment.handId,
    open: !!asked,
    toggle: (from: HTMLElement) => {
      const anchor = from.getBoundingClientRect();
      setAsked((now) => (now || !handMoment ? null : { hand: handMoment, log: lastLog, anchor }));
    },
    window: hand && <ShareHandWindow key={`${hand.handId}:${!!hand.withOwnCards}`} hand={hand} log={log} share={shareHand} anchor={asked.anchor} keepClear={KEEP_CLEAR} onClose={close} />,
  };
}

/** Friends see that this player sits here and may look on. */
export function useSeenByFriends(roomCode: string, seatedHere: boolean): void {
  useEffect(() => {
    if (!seatedHere) return;
    social.sits(roomCode);
    return () => social.sits(null);
  }, [roomCode, seatedHere]);
}

/** A party follows whoever leads it to this table. */
export function useBringsParty(inviteCode: string, seatedHere: boolean): void {
  const { party } = useSocial();
  // Only the moment of sitting down counts: with a second table in another tab the party would be sent back and forth.
  const bringsParty = useEffectEvent(() => {
    if (party?.table !== inviteCode) void social.goTo(inviteCode);
  });
  const leadsHere = seatedHere && !!party?.leads && PARTY_TABLE.test(inviteCode);
  useEffect(() => {
    if (leadsHere) bringsParty();
  }, [leadsHere]);
}
