import { motion } from 'framer-motion';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import type { ChallengeStep } from '../../../shared/types/protocol';
import { fmtInt } from '../../../shared/utils/format';
import { DUR, EASE } from '../ui/motion';

/** More would not be read before the next hand begins. */
const MOST = 2;

/** Under "Du gewinnst": what this hand counted for. A challenge it completed comes first, with its RP. */
export default function ChallengeNote({ steps }: { steps: ChallengeStep[] }) {
  const reduce = useReducedMotion();
  const shown = [...steps].sort((a, b) => b.rp - a.rp).slice(0, MOST);
  return (
    <motion.ul
      className="kyoto-challenge-note"
      data-qa="challenge-note"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: reduce ? DUR.calm : DUR.enter, delay: reduce ? 0 : DUR.move, ease: EASE.out }}
    >
      {shown.map((s) => (
        <li key={s.name}>
          {s.name}{' '}
          <span className="kyoto-challenge-count num">
            {fmtInt(s.count)}/{fmtInt(s.goal)}
          </span>
          {s.rp > 0 && <span className="kyoto-challenge-rp num">+{fmtInt(s.rp)} RP</span>}
        </li>
      ))}
    </motion.ul>
  );
}
