/** Opens a table of one's own on the server and returns its invite code. */
import { generateInviteKey, generateRoomCode } from '../../../shared/utils/tableCodes';
import { DEFAULT_TABLE_SKIN } from '../../../shared/cosmetics/loadout';
import { getLoadout } from '../../cosmetics/loadoutStore';
import { openOwnTable } from '../../room/ownTable';
import { saveCreateParams, type CreateParams } from '../../room/roomSession';
import { randomCode } from '../../../shared/utils/randomCode';
import { recordRecentRoom } from '../../utils/recentRooms';
import { activePassword, blindsLabel, hasThreeCards, isFast, tableSkinFor, type TableSetup } from './tableSetup';

/** `lasting`: for a planned evening. */
export async function createTable(setup: TableSetup, lasting = false): Promise<string> {
  const code = generateRoomCode();
  const inviteKey = setup.isPublic ? generateInviteKey() : undefined;
  const pw = activePassword(setup);
  const tableSkinId = tableSkinFor(setup, getLoadout().tableSkin);
  const rules: CreateParams = {
    creator: randomCode(16),
    sb: setup.stake.smallBlind,
    bb: setup.stake.bigBlind,
    stack: setup.stackBB * setup.stake.bigBlind,
    timer: setup.timer,
    seats: setup.seats,
    visibility: setup.isPublic ? 'public' : 'private',
    ...(hasThreeCards(setup) ? { threeCardRule: true } : {}),
    ...(isFast(setup) ? { fastPace: true } : {}),
    ...(tableSkinId === DEFAULT_TABLE_SKIN ? {} : { tableSkinId }),
    ...(inviteKey ? { inviteKey } : {}),
    ...(pw ? { pw } : {}),
  };
  saveCreateParams(code, rules, lasting);
  await openOwnTable(code, rules);
  const inviteCode = inviteKey ? `${code}-${inviteKey}` : code;
  recordRecentRoom(inviteCode, `${blindsLabel(setup.stake)} · ${setup.seats} Plätze`);
  return inviteCode;
}
