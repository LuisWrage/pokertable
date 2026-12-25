/** Opens a table of one's own on the server and returns its invite code. */
import { generateInviteKey, generateRoomCode } from '../../../shared/utils/tableCodes';
import { DEFAULT_TABLE_SKIN } from '../../../shared/cosmetics/loadout';
import { getLoadout } from '../../cosmetics/loadoutStore';
import { openOwnTable } from '../../room/ownTable';
import { saveCreateParams, type CreateParams } from '../../room/roomSession';
import { randomCode } from '../../../shared/utils/randomCode';
import { recordRecentRoom } from '../../utils/recentRooms';
import { activePassword, asksTwice, blindsLabel, hasThreeCards, isFast, startOf, tableSkinFor, tournamentOf, type TableSetup } from './tableSetup';

/** `lasting`: for a planned evening. */
export async function createTable(setup: TableSetup, lasting = false): Promise<string> {
  const code = generateRoomCode();
  const inviteKey = setup.isPublic ? generateInviteKey() : undefined;
  const pw = activePassword(setup);
  const tableSkinId = tableSkinFor(setup, getLoadout().tableSkin);
  const { stake, stackBB } = startOf(setup);
  const tournamentMin = tournamentOf(setup);
  const rules: CreateParams = {
    creator: randomCode(16),
    sb: stake.smallBlind,
    bb: stake.bigBlind,
    stack: stackBB * stake.bigBlind,
    timer: setup.timer,
    seats: setup.seats,
    visibility: setup.isPublic ? 'public' : 'private',
    ...(hasThreeCards(setup) ? { threeCardRule: true } : {}),
    ...(tournamentMin ? { tournamentMin } : {}),
    ...(asksTwice(setup) ? { runTwice: true } : {}),
    ...(isFast(setup) ? { fastPace: true } : {}),
    ...(tableSkinId === DEFAULT_TABLE_SKIN ? {} : { tableSkinId }),
    ...(inviteKey ? { inviteKey } : {}),
    ...(pw ? { pw } : {}),
  };
  saveCreateParams(code, rules, lasting);
  await openOwnTable(code, rules);
  const inviteCode = inviteKey ? `${code}-${inviteKey}` : code;
  recordRecentRoom(inviteCode, `${tournamentMin ? 'Turnier' : blindsLabel(stake)} · ${setup.seats} Plätze`);
  return inviteCode;
}
