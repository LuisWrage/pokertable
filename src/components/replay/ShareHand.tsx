import { hasShareSheet } from '#platform/share';
import { useRef, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import type { KeptHand } from '../../../shared/types/protocol';
import { useDialog } from '../../hooks/useDialog';
import type { ShareHand } from '../../hooks/useRoomConnection';
import { handUrl } from '../../hooks/useRoute';
import type { Box } from '../../social/placeWindow';
import { shareLink } from '../../utils/shareLink';
import { useWindowPlace, type KeepClear } from '../social/useWindowPlace';
import Button from '../ui/Button';
import Field from '../ui/Field';
import { KyotoSwitchRow } from '../ui/KyotoSwitch';
import Window from '../ui/Window';
import { DUR, EASE } from '../ui/motion';

const HELP = {
  copied: 'Der Link ist kopiert.',
  again: 'Dein Link ist fertig. Tipp noch einmal zum Teilen.',
  failed: 'Der Link kam nicht zustande. Prüfe deine Verbindung und versuch es noch einmal.',
} as const;

interface FormProps {
  hand: KeptHand;
  share: ShareHand;
  /** The line above already says what happened: only a sentence with more in it is written here. */
  inList?: boolean;
}

/** One finished hand: what happened, whether the own cards are in it, and the link. */
export function ShareHandForm({ hand, share, inList }: FormProps) {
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
      {(!inList || sentence !== hand.sentence) && <p className="share-hand-sentence" data-qa="share-sentence">{sentence}</p>}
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
      {byHand && link && <Field label="Link zur Hand" readOnly autoFocus value={handUrl(link)} onChange={() => undefined} onFocus={(e) => e.currentTarget.select()} />}
      <div className="ui-actions">
        <Button kind="main" icon={hasShareSheet() ? 'share' : 'link'} data-qa="share-link" loading={busy} onClick={() => void send()}>
          {hasShareSheet() ? 'Link teilen' : 'Link kopieren'}
        </Button>
        {link && (
          <Button kind="quiet" data-qa="share-watch" href={handUrl(link)} target="_blank" rel="noreferrer">
            Ansehen
          </Button>
        )}
      </div>
      <p className="share-hand-help" role="status">{help ? HELP[help] : 'Beim Namen nennt der Link nur dich und deine Freunde.'}</p>
    </div>
  );
}

/** Quiet button after a hand worth sharing. `below`: it stands together with the "Zeigen" menu. */
export function ShareHandButton({ open, below, onOpen }: { open: boolean; below: boolean; onOpen: (from: HTMLElement) => void }) {
  return (
    <motion.div className={`share-hand-place${below ? ' is-below' : ''}`} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: DUR.enter, ease: EASE.out } }}>
      <Button kind="quiet" icon="share" className="share-hand-btn" data-qa="share-hand" data-opens-share="" aria-expanded={open} onClick={(e) => onOpen(e.currentTarget)}>
        Hand teilen
      </Button>
    </motion.div>
  );
}

interface WindowProps extends FormProps {
  anchor: Box;
  keepClear: KeepClear;
  onClose: () => void;
}

/** Stands beside the button and never locks the table: the next hand may begin while it is open. */
export function ShareHandWindow({ hand, share, anchor, keepClear, onClose }: WindowProps): ReactNode {
  const panel = useRef<HTMLElement>(null);
  useDialog(panel, true, onClose);
  const at = useWindowPlace(panel, anchor, keepClear, '[data-opens-share]', onClose);
  return (
    <Window ref={panel} title="Hand teilen" onClose={onClose} className={`share-hand-window${at ? ' is-placed' : ''}`} style={at ?? undefined} role="dialog" tabIndex={-1} data-qa="share-window">
      <ShareHandForm hand={hand} share={share} />
    </Window>
  );
}
