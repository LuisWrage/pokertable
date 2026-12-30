import { motion, useIsPresent } from 'framer-motion';
import type { CompetitiveSeatState } from '../../../shared/types/protocol';
import { DIALOG } from '../../config/motion';
import { useNow } from '../../hooks/useNow';
import { LineIcon } from './CompIcon';

/** Only for the AFK player: calm basalt card bottom centre with the grace countdown and "Ich bin da". */
export default function PresenceOverlay({ comp, onConfirm }: { comp: CompetitiveSeatState; onConfirm: () => void }) {
  const grace = comp.afkGraceDeadlineAt;
  const now = useNow(grace !== null);
  const left = grace !== null ? Math.max(0, Math.ceil((grace - now) / 1000)) : null;
  const present = useIsPresent();
  return (
    <motion.div className="kc-presence" role="alertdialog" aria-labelledby="kc-presence-title" data-qa="presence-overlay" {...DIALOG} style={{ pointerEvents: present ? undefined : 'none' }}>
      <p className="kc-presence-title" id="kc-presence-title">
        <LineIcon name="afk" size={14} />
        Noch da?{left !== null && <span className="kc-num tabular-nums"> {left} s</span>}
      </p>
      <p className="kc-presence-text">
        {left !== null
          ? 'Die Mehrheit am Tisch möchte deinen Platz freigeben.'
          : 'Du hast zwei Hände nicht gespielt und wirst automatisch gefoldet.'}
      </p>
      <button type="button" className="kc-primary" data-qa="confirm-presence" onClick={onConfirm} autoFocus>
        Ich bin da
      </button>
    </motion.div>
  );
}
