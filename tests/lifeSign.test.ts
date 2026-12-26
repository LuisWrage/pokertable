import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { askForLife } from '../src/room/lifeSign';

const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
const comesBack = () => page.dispatchEvent(new Event('visibilitychange'));

class Line extends EventTarget {
  readonly OPEN = 1;
  readyState = 1;
  sent: string[] = [];
  reconnect = vi.fn();
  send = (text: string) => { this.sent.push(text); return true; };
}
let line: Line;
let stop: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('document', page);
  vi.stubGlobal('window', new EventTarget());
  page.visibilityState = 'visible';
  line = new Line();
  stop = askForLife(line as never);
});
afterEach(() => {
  stop();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('asks at once when somebody comes back, and connects again when nothing answers', () => {
  comesBack();
  expect(line.sent).toEqual(['ping']);
  vi.advanceTimersByTime(2900);
  expect(line.reconnect).not.toHaveBeenCalled();
  vi.advanceTimersByTime(200);
  expect(line.reconnect).toHaveBeenCalledTimes(1);
});

it('takes anything the table says for a sign of life', () => {
  comesBack();
  line.dispatchEvent(new Event('message'));
  vi.advanceTimersByTime(10_000);
  expect(line.reconnect).not.toHaveBeenCalled();
});

it('asks one question at a time, and now and then while the page is looked at', () => {
  comesBack();
  comesBack();
  expect(line.sent).toHaveLength(1);
  line.dispatchEvent(new Event('message'));
  vi.advanceTimersByTime(15_000);
  expect(line.sent).toHaveLength(2);
});

it('leaves a hidden page, a line that connects already and a table that was left alone', () => {
  page.visibilityState = 'hidden';
  vi.advanceTimersByTime(60_000);
  page.visibilityState = 'visible';
  line.readyState = 3;
  comesBack();
  line.readyState = 1;
  stop();
  comesBack();
  vi.advanceTimersByTime(60_000);
  expect(line.sent).toEqual([]);
  expect(line.reconnect).not.toHaveBeenCalled();
});

it('does not hurry a connection that has just been lost', () => {
  comesBack();
  line.dispatchEvent(new Event('close'));
  vi.advanceTimersByTime(10_000);
  expect(line.reconnect).not.toHaveBeenCalled();
});

it('is patient with a slow line in the middle of a visit, but not once somebody comes back', () => {
  vi.advanceTimersByTime(15_000);
  expect(line.sent).toEqual(['ping']);
  vi.advanceTimersByTime(7900);
  expect(line.reconnect).not.toHaveBeenCalled();
  vi.advanceTimersByTime(200);
  expect(line.reconnect).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(7000); // the next question, 30 s in
  expect(line.sent).toHaveLength(2);
  comesBack();
  expect(line.sent).toHaveLength(2);
  vi.advanceTimersByTime(3000);
  expect(line.reconnect).toHaveBeenCalledTimes(2);
});
