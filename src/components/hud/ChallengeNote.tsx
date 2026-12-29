import { motion } from 'framer-motion';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import type { ChallengeStep } from '../../../shared/types/protocol';
import { fmtInt } from '../../../shared/utils/format';
import { DUR } from '../../config/motion';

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
      initial={{ opacity: 0, y: reduce ? 0 : -4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduce ? DUR.still : DUR.slow, delay: reduce ? 0 : 0.35, ease: 'easeOut' }}
    >
      {shown.map((s) => (
        <li key={s.name}>
          {s.name}{' '}
          <span className="kyoto-challenge-count">
            {fmtInt(s.count)}/{fmtInt(s.goal)}
          </span>
          {s.rp > 0 && <span className="kyoto-challenge-rp">+{fmtInt(s.rp)} RP</span>}
        </li>
      ))}
    </motion.ul>
  );
}
