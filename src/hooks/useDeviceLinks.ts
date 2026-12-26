import { onLink } from '#platform/links';
import { keepAwake } from '#platform/phone';
import { useEffect, useEffectEvent, useState } from 'react';
import { usePageVisible } from './usePageVisible';
import { parseRoute, type Navigate, type Route } from './useRoute';

/** Whether both show the same thing, whatever invitation the address carries. */
function samePlace(a: Route, b: Route): boolean {
  if (a.name === 'room') return b.name === 'room' && a.roomCode === b.roomCode;
  return a.name !== 'lobby' && a.name === b.name && a.id === b.id;
}

/**
 * Links the device hands to the open page. From a table nobody is sent away without being asked: `asked` is the link that
 * waits for the answer.
 */
export function useDeviceLinks(route: Route, navigate: Navigate) {
  const [asked, setAsked] = useState<string | null>(null);
  const open = useEffectEvent((path: string) => {
    if (samePlace(parseRoute(path), route)) return;
    if (route.name === 'room') setAsked(path);
    else navigate(path);
  });
  useEffect(() => onLink((path) => open(path)), []);
  // Whoever went somewhere else meanwhile has answered.
  useEffect(() => setAsked(null), [route]);
  return {
    asked: asked && parseRoute(asked),
    go: () => {
      setAsked(null);
      if (asked) navigate(asked);
    },
    stay: () => setAsked(null),
  };
}

/** The screen does not go dark while somebody waits for their turn. */
export function useAwakeAtTable(atTable: boolean): void {
  const visible = usePageVisible();
  useEffect(() => keepAwake(atTable && visible), [atTable, visible]);
}
