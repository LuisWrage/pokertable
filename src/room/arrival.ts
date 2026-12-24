/** Somebody comes to a table to play with their party, not to look around: the room gives them a seat by itself. */
import { splitInviteCode } from '../../shared/utils/tableCodes';

let goal: string | null = null;

export function comeToPlay(inviteCode: string): void {
  goal = splitInviteCode(inviteCode).roomCode;
}

export const comesToPlay = (roomCode: string): boolean => goal === roomCode;

export function arrived(): void {
  goal = null;
}
