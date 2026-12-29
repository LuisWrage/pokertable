import { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from '../audio/soundEngine';
import { useEmoteBar } from '../cosmetics/loadoutStore';
import type { ClientMessage } from '../../shared/types/protocol';
import { deviceStore } from '../utils/browserStorage';
import { feel } from '../utils/feel';
import { isModalOpen } from '../utils/modalOpen';
import { isTypingTarget } from '../utils/typingTarget';
import type { SentSticker } from '../utils/stickerRow';

const EMOJI_MUTE_KEY = 'pokerclub:emojiMuted';
const EMOJI_COOLDOWN_MS = 1500;

/** The player's stickers: on or off, the open menu, sending with its pause, and the keys E and 1 to 8. */
export function useStickers(seated: boolean, send: (msg: ClientMessage) => void) {
  const emotes = useEmoteBar();
  const [on, setOn] = useState(() => deviceStore.getItem(EMOJI_MUTE_KEY) !== 'true');
  const [open, setOpen] = useState(false);
  const [cooling, setCooling] = useState(false);
  /** The sticker just sent from the phone's row: it flies to the table while the others fade. */
  const [sent, setSent] = useState<SentSticker | null>(null);

  useEffect(() => {
    if (open) feel('step');
  }, [open]);

  const lastSentAt = useRef(0);
  const sendSticker = useCallback(
    (emojiId: string) => {
      if (!seated) return;
      const now = Date.now();
      if (now - lastSentAt.current < EMOJI_COOLDOWN_MS) return;
      lastSentAt.current = now;
      setCooling(true);
      window.setTimeout(() => setCooling(false), EMOJI_COOLDOWN_MS);
      soundEngine.unlock();
      feel('place');
      send({ type: 'emoji:send', emojiId });
      setOpen(false);
    },
    [seated, send],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target) || isModalOpen() || !seated || !on) return;
      if (e.key === 'Escape') setOpen(false);
      if (e.key.toLowerCase() === 'e') {
        e.preventDefault();
        setOpen((o) => !o);
        return;
      }
      const emote = emotes.find((em) => em.shortcut === e.key);
      if (emote) {
        e.preventDefault();
        sendSticker(emote.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [seated, sendSticker, emotes, on]);

  const toggle = () => {
    const next = !on;
    deviceStore.setItem(EMOJI_MUTE_KEY, String(!next));
    setOn(next);
    if (!next) setOpen(false);
  };
  const pickFromRow = (emojiId: string) => {
    setSent({ id: emojiId, at: performance.now() });
    sendSticker(emojiId);
  };
  const landed = () => setSent((s) => s && { ...s, landedAt: performance.now() });
  return { on, toggle, open, setOpen, cooling, send: sendSticker, sent, setSent, pickFromRow, landed };
}
