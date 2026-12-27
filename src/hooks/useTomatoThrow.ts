import { useCallback, useEffect, useState } from 'react';
import { soundEngine } from '../audio/soundEngine';
import type { ClientMessage } from '../../shared/types/protocol';
import { useDismiss } from './useDismiss';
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
      send({ type: 'table:throwTomato', targetSeatIndex });
      setSpent(chargeKey);
      setAiming(false);
    },
    [send, chargeKey],
  );
  useEffect(() => {
    if (!ready) setAiming(false);
  }, [ready]);
  // A press anywhere but on a target ring or the button itself cancels; the charge stays until it expires.
  useDismiss(aiming, (target) => !!target.closest('.kyoto-tomato-target, .kyoto-tomato-btn'), () => setAiming(false));
  return { charge: ready ? charge : null, chargeKey, aiming: aiming && ready, setAiming, expire, throwAt };
}
