import { useCallback, useEffect, useState } from 'react';
import { soundEngine } from '../audio/soundEngine';
import { feel } from '../utils/feel';
import type { ClientMessage } from '../../shared/types/protocol';
import type { TomatoCharge } from './useRoomConnection';

/** "Tomate werfen": one earned throw (bad beat or painful fold), first the button, then the target. */
export function useTomatoThrow(charge: TomatoCharge | null, seated: boolean, send: (msg: ClientMessage) => void) {
  const [aiming, setAiming] = useState(false);
  const [spent, setSpent] = useState<string | null>(null);
  const chargeKey = charge ? `${charge.handId}-${charge.deadline}` : null;
  const ready = !!charge && seated && chargeKey !== spent;

  const expire = useCallback(() => {
    setSpent(chargeKey);
    setAiming(false);
  }, [chargeKey]);
  const throwAt = useCallback(
    (targetSeatIndex: number) => {
      soundEngine.unlock();
      feel('done');
      send({ type: 'table:throwTomato', targetSeatIndex });
      setSpent(chargeKey);
      setAiming(false);
    },
    [send, chargeKey],
  );
  useEffect(() => {
    if (!ready) setAiming(false);
  }, [ready]);
  useEffect(() => {
    if (!aiming) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAiming(false);
    };
    // A press anywhere but a target ring or the button itself cancels (the charge stays until it expires).
    const onDown = (e: PointerEvent) => {
      const t = e.target;
      if (t instanceof Element && t.closest('.kyoto-tomato-target, .kyoto-tomato-btn')) return;
      setAiming(false);
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [aiming]);
  return { charge: ready ? charge : null, chargeKey, aiming: aiming && ready, setAiming, expire, throwAt };
}
