import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installPictureGuard } from '../src/utils/pictureGuard';

/** An event as if it had started on an element with this tag. */
function fire(doc: EventTarget, type: string, tagName: string): boolean {
  const event = new Event(type, { cancelable: true });
  Object.defineProperty(event, 'target', { value: { tagName } });
  doc.dispatchEvent(event);
  return event.defaultPrevented;
}

describe('picture guard', () => {
  let doc: EventTarget;
  let remove: () => void;
  beforeEach(() => {
    doc = new EventTarget();
    remove = installPictureGuard(doc);
  });
  afterEach(() => remove());

  it.each(['contextmenu', 'dragstart'])('stops %s on a picture', (type) => {
    expect(fire(doc, type, 'IMG')).toBe(true);
  });

  it.each(['INPUT', 'A', 'DIV'])('leaves the menu on %s alone', (tag) => {
    expect(fire(doc, 'contextmenu', tag)).toBe(false);
  });

  it('is gone after the cleanup', () => {
    remove();
    expect(fire(doc, 'contextmenu', 'IMG')).toBe(false);
  });
});
