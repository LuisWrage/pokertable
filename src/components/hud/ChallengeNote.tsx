import { motion } from 'framer-motion';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import type { ChallengeStep } from '../../../shared/types/protocol';
import { fmtInt } from '../../../shared/utils/format';
import { TOAST } from '../../config/motion';

/** More would not be read before the next hand begins. */
const MOST = 2;
/** It comes a moment after the result it belongs to. */
const AFTER_S = 0.35;

/** Under "Du gewinnst": what this hand counted for. A challenge it completed comes first, with its RP. */
export default function ChallengeNote({ steps }: { steps: ChallengeStep[] }) {
  const reduce = useReducedMotion();
  const shown = [...steps].sort((a, b) => b.rp - a.rp).slice(0, MOST);
  return (
    <motion.ul
      className="kyoto-challenge-note"
      data-qa="challenge-note"
      {...TOAST}
      animate={{ ...TOAST.animate, transition: { ...TOAST.animate.transition, delay: reduce ? 0 : AFTER_S } }}
    >
      {shown.map((s) => (
        <li key={s.name}>
          <span className="kyoto-challenge-name">{s.name}</span>{' '}
          <span className="kyoto-challenge-count">
            {fmtInt(s.count)}/{fmtInt(s.goal)}
          </span>
          {s.rp > 0 && <span className="kyoto-challenge-rp">+{fmtInt(s.rp)} RP</span>}
        </li>
      ))}
    </motion.ul>
  );
}
