import { hasShareSheet } from '#platform/share';
import { useRef, useState, type ReactNode } from 'react';
import { motion, useIsPresent } from 'framer-motion';
import type { KeptHand } from '../../../shared/types/protocol';
import { useDialog } from '../../hooks/useDialog';
import type { ShareHand } from '../../hooks/useRoomConnection';
import { handUrl } from '../../hooks/useRoute';
import type { Box } from '../../social/placeWindow';
import { shareLink } from '../../utils/shareLink';
import HudIcon from '../hud/HudIcon';
import { useWindowPlace, type KeepClear } from '../social/useWindowPlace';
import { KyotoSwitchRow } from '../ui/KyotoSwitch';
import { DUR, WINDOW } from '../../config/motion';

const HELP = {
  copied: 'Der Link ist kopiert.',
  again: 'Dein Link ist fertig. Tipp noch einmal zum Teilen.',
  failed: 'Das hat gerade nicht geklappt. Versuch es gleich noch einmal.',
} as const;

interface FormProps {
  hand: KeptHand;
  share: ShareHand;
}

/** One finished hand: what happened, whether the own cards are in it, and the link. */
export function ShareHandForm({ hand, share }: FormProps) {
  const [own, setOwn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState<keyof typeof HELP | null>(null);
  /** The browser refused to share and to copy: only then the link itself is shown, to be taken by hand. */
  const [byHand, setByHand] = useState(false);
  const [links, setLinks] = useState<{ open?: string; own?: string }>({});
  const link = links[own ? 'own' : 'open'];
  const sentence = (own && hand.withOwnCards) || hand.sentence;

  const send = async () => {
    setBusy(true);
    const id = link ?? (await share(hand.handId, own));
    setBusy(false);
    if (!id) return setHelp('failed');
    setLinks((all) => ({ ...all, [own ? 'own' : 'open']: id }));
    const done = await shareLink({ title: sentence, url: handUrl(id) });
    setByHand(done === 'refused');
    setHelp(done === 'copied' || done === 'again' ? done : null);
  };

  return (
    <div className="share-hand-form">
      <p className="share-hand-sentence" data-qa="share-sentence">{sentence}</p>
      {hand.withOwnCards && (
        <KyotoSwitchRow
          checked={own}
          label="Meine Karten zeigen"
          onChange={(on) => {
            setOwn(on);
            setHelp(null);
          }}
        />
      )}
      {byHand && link && <input className="hud-field" readOnly autoFocus aria-label="Link zur Hand" value={handUrl(link)} onFocus={(e) => e.currentTarget.select()} />}
      <div className="share-hand-buttons">
        <button type="button" className="kd-btn is-primary" data-qa="share-link" disabled={busy} aria-busy={busy} onClick={() => void send()}>
          {hasShareSheet() ? 'Link teilen' : 'Link kopieren'}
        </button>
        {link && (
          <a className="kd-btn is-secondary" data-qa="share-watch" href={handUrl(link)} target="_blank" rel="noreferrer">
            Ansehen
          </a>
        )}
      </div>
      <p className="share-hand-help" role="status">{help ? HELP[help] : 'Beim Namen nennt der Link nur dich und deine Freunde.'}</p>
    </div>
  );
}

/** Quiet button after a hand worth sharing. `below`: it stands together with the "Zeigen" menu. */
export function ShareHandButton({ open, below, onOpen }: { open: boolean; below: boolean; onOpen: (from: HTMLElement) => void }) {
  return (
    <motion.button
      type="button"
      className={`share-hand-btn${below ? ' is-below' : ''}`}
      data-qa="share-hand"
      data-opens-share=""
      aria-expanded={open}
      onClick={(e) => onOpen(e.currentTarget)}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: DUR.window }}
    >
      <HudIcon name="share" size={18} stroke={1.6} />
      <span>Hand teilen</span>
    </motion.button>
  );
}

interface WindowProps extends FormProps {
  anchor: Box;
  keepClear: KeepClear;
  onClose: () => void;
}

/** Stands beside the button and never locks the table: the next hand may begin while it is open. */
export function ShareHandWindow({ hand, share, anchor, keepClear, onClose }: WindowProps): ReactNode {
  const panel = useRef<HTMLDivElement>(null);
  const present = useIsPresent();
  useDialog(panel, present, onClose);
  const at = useWindowPlace(panel, anchor, keepClear, '[data-opens-share]', onClose, present);
  return (
    <motion.div {...WINDOW} ref={panel} className={`pw share-hand-window${at ? ' is-placed' : ''}${present ? '' : ' is-leaving'}`} style={at ?? undefined} role="dialog" aria-label="Hand teilen" tabIndex={-1} data-qa={present ? 'share-window' : undefined}>
      <header className="pw-head">
        <h2 className="pw-name">Hand teilen</h2>
        <button type="button" className="pw-close" aria-label="Schließen" onClick={onClose}>
          <HudIcon name="close" size={18} stroke={1.6} />
        </button>
      </header>
      <ShareHandForm hand={hand} share={share} />
    </motion.div>
  );
}
