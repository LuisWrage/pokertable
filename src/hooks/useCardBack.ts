import { useCompetitiveTable } from '../components/competitive/competitiveContext';
import { cardBackSrc } from '../config/assets';

/** The card back of the current table (competitive tables use the aizome variant of the same vector back). */
export function useCardBack(): string {
  return cardBackSrc(useCompetitiveTable() !== null);
}
