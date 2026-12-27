import { hasShareSheet } from '#platform/share';
import { useRef, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { bestFive } from '../../../shared/social/career';
import type { CardCode, HandLogEntry, KeptHand } from '../../../shared/types/protocol';
import { HERO_CARDS } from '../../croupier/screen';
import { useDialog } from '../../hooks/useDialog';
import type { ShareHand } from '../../hooks/useRoomConnection';
import { handUrl } from '../../hooks/useRoute';
import type { Box } from '../../social/placeWindow';
import { shareLink } from '../../utils/shareLink';
import HandCards from '../challenges/HandCards';
import { useWindowPlace, type KeepClear } from '../social/useWindowPlace';
import Button from '../ui/Button';
import Field from '../ui/Field';
import { KyotoSwitchRow } from '../ui/KyotoSwitch';
import Window from '../ui/Window';
import { DUR, EASE } from '../ui/motion';

const HELP = {
  copied: 'Link kopiert.',
  again: 'Dein Link ist fertig. Tipp noch einmal zum Teilen.',
  failed: 'Der Link ließ sich nicht erstellen. Prüfe deine Verbindung und versuch es noch einmal.',
} as const;

/** What a win shows at the own stool, its rim and the chips it brought, stays in sight too, and not a corner lies on the own cards. */
const OWN_WIN: KeepClear = [[HERO_CARDS, 600], ['.is-hero .kyoto-win-rim', 60], ['[data-qa="hero-win-plus"]', 60]];
/** On an upright phone nothing fits beside the own place: the window stands right above the own cards, or its button without any. */
const PHONE = '(max-width: 639px)';
const OWN_PLACE = `${HERO_CARDS}, .kyoto-seat.is-hero, .is-hero .kyoto-win-rim, [data-qa="hero-win-plus"]`;
const GAP = 8;
const aboveOwnPlace = (button: Box) => {
  const tops = [...document.querySelectorAll(OWN_PLACE)].map((el) => el.getBoundingClientRect()).filter((r) => r.height > 0).map((r) => r.top);
  return { bottom: Math.round(window.innerHeight - Math.min(button.top, ...tops) + GAP) };
};

/** The five cards that took the pot, if the whole table saw them. */
function winningFive(log: HandLogEntry | null | undefined): CardCode[] {
  if (!log || log.twice || log.winners.length !== 1 || log.board.length < 5) return [];
  const hole = log.revealedHoleCards?.[log.winners[0].playerId]?.filter((c) => c !== null) ?? [];
  return hole.length === 2 ? bestFive(hole, log.board) : [];
}

interface FormProps {
  hand: KeptHand;
  share: ShareHand;
  /** What the table saw of this hand: its cards stand beside the sentence. */
  log?: HandLogEntry | null;
  /** The line above already says what happened: only a sentence with more in it is written here. */
  inList?: boolean;
}

/** One finished hand: what happened, whether the own cards are in it, and the link. */
export function ShareHandForm({ hand, share, log, inList }: FormProps) {
  const [own, setOwn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState<keyof typeof HELP | null>(null);
  /** The browser refused to share and to copy: only then the link itself is shown, to be taken by hand. */
  const [byHand, setByHand] = useState(false);
  const [links, setLinks] = useState<{ open?: string; own?: string }>({});
  const link = links[own ? 'own' : 'open'];
  const sentence = (own && hand.withOwnCards) || hand.sentence;
  const won = log?.handId === hand.handId ? winningFive(log) : [];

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
      {(!inList || sentence !== hand.sentence) && (
        <div className="share-hand-what">
          {won.length > 0 && <HandCards codes={won} />}
          <p className="share-hand-sentence" data-qa="share-sentence">{sentence}</p>
        </div>
      )}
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
        {link && (
          <Button kind="quiet" data-qa="share-watch" href={handUrl(link)} target="_blank" rel="noreferrer">
            Ansehen
          </Button>
        )}
        <Button kind={inList ? 'side' : 'main'} icon={hasShareSheet() ? 'share' : 'link'} data-qa="share-link" loading={busy} onClick={() => void send()}>
          {hasShareSheet() ? 'Link teilen' : 'Link kopieren'}
        </Button>
      </div>
      <p className="share-hand-help" role="status">{help ? HELP[help] : 'Im Link stehen nur dein Name und die deiner Freunde.'}</p>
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

/** Never locks the table: the next hand may begin while it is open, so the own cards stay in sight. */
export function ShareHandWindow({ hand, share, log, anchor, keepClear, onClose }: WindowProps): ReactNode {
  const panel = useRef<HTMLElement>(null);
  useDialog(panel, true, onClose);
  const at = useWindowPlace(panel, anchor, [...keepClear, ...OWN_WIN], '[data-opens-share]', onClose);
  const [above] = useState(() => (window.matchMedia(PHONE).matches ? aboveOwnPlace(anchor) : null));
  const place = above ?? at;
  return (
    <Window ref={panel} title="Hand teilen" onClose={onClose} className={`share-hand-window${at ? ' is-placed' : ''}`} style={place ?? undefined} role="dialog" tabIndex={-1} data-qa="share-window">
      <ShareHandForm hand={hand} share={share} log={log} />
    </Window>
  );
}
