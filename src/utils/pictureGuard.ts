/**
 * No "save picture" menu and no dragging a picture out of the window. The menu stays everywhere else (links, text
 * fields). It is a hurdle for a quick grab, not a lock: what a browser shows, a browser can keep. The long press on an
 * iPhone sends no `contextmenu`; `-webkit-touch-callout` in styles/base.css covers it.
 */
const isPicture = (target: EventTarget | null) => (target as Partial<Element> | null)?.tagName?.toLowerCase() === 'img';

const keepPicture = (e: Event) => {
  if (isPicture(e.target)) e.preventDefault();
};

/** Returns the cleanup. */
export function installPictureGuard(doc: EventTarget = document): () => void {
  doc.addEventListener('contextmenu', keepPicture);
  doc.addEventListener('dragstart', keepPicture);
  return () => {
    doc.removeEventListener('contextmenu', keepPicture);
    doc.removeEventListener('dragstart', keepPicture);
  };
}
