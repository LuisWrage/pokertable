/** Opens a table of one's own on the server and returns its invite code. */
import { generateInviteKey, generateRoomCode } from '../../hooks/useRoute';
import { openOwnTable } from '../../room/ownTable';
import { saveCreateParams, type CreateParams } from '../../room/roomSession';
import { randomCode } from '../../utils/randomCode';
import { recordRecentRoom } from '../../utils/recentRooms';
import { activePassword, blindsLabel, hasThreeCards, type TableSetup } from './tableSetup';

export async function createTable(setup: TableSetup): Promise<string> {
  const code = generateRoomCode();
  const inviteKey = setup.isPublic ? generateInviteKey() : undefined;
  const pw = activePassword(setup);
  const rules: CreateParams = {
    creator: randomCode(16),
    sb: setup.stake.smallBlind,
    bb: setup.stake.bigBlind,
    stack: setup.stackBB * setup.stake.bigBlind,
    timer: setup.timer,
    seats: setup.seats,
    visibility: setup.isPublic ? 'public' : 'private',
    ...(hasThreeCards(setup) ? { threeCardRule: true } : {}),
    ...(inviteKey ? { inviteKey } : {}),
    ...(pw ? { pw } : {}),
  };
  saveCreateParams(code, rules);
  await openOwnTable(code, rules);
  const inviteCode = inviteKey ? `${code}-${inviteKey}` : code;
  recordRecentRoom(inviteCode, `${blindsLabel(setup.stake)} · ${setup.seats} Plätze`);
  return inviteCode;
}
