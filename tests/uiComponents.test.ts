import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import Button from '../src/components/ui/Button';
import Choice from '../src/components/ui/Choice';
import DateField from '../src/components/ui/DateField';
import EmptyState from '../src/components/ui/EmptyState';
import Field from '../src/components/ui/Field';
import IconButton from '../src/components/ui/IconButton';
import Nav from '../src/components/ui/Nav';
import Progress from '../src/components/ui/Progress';

const count = (html: string, part: string) => html.split(part).length - 1;

describe('components of the interface', () => {
  it('a button keeps the class names of its place, and on its way it says so and answers no press', () => {
    const html = renderToStaticMarkup(Button({ kind: 'main', className: 'lc-cta', loading: true, children: 'Beitreten' }));
    expect(html).toContain('<button type="button" aria-busy="true" aria-disabled="true" class="lc-cta ui-btn is-main is-m is-loading">');
    expect(html).toContain('Beitreten');
  });

  it('the large yellow button speaks in Hepta, every other one only where it is asked to', () => {
    const look = (props: Partial<Parameters<typeof Button>[0]>) => renderToStaticMarkup(createElement(Button, { children: 'Los', ...props } as Parameters<typeof Button>[0]));
    expect(look({ kind: 'main', size: 'l' })).toContain('is-display');
    expect(look({ kind: 'main' })).not.toContain('is-display');
    expect(look({ kind: 'quiet', size: 'l' })).not.toContain('is-display');
    expect(look({ kind: 'quiet', size: 'l', display: true })).toContain('is-display');
  });

  it('a button with an address is a link', () => {
    expect(renderToStaticMarkup(Button({ href: '/?table=CLUB-1', children: 'Zum Tisch' }))).toMatch(/^<a href="\/\?table=CLUB-1" class="ui-btn is-side is-m">/);
  });

  it('a date reads in German words, and the input of the device stays there for the keyboard and for screen readers', () => {
    const look = (value: string) => renderToStaticMarkup(createElement(DateField, { label: 'Termin', id: 'when', value, onChange: () => {} }));
    const html = look('2026-12-28T20:00');
    expect(html).toContain('aria-hidden="true">Mo, 28. Dez., 20:00</span>');
    expect(html).toMatch(/<label class="ui-field-label" for="when">Termin<\/label>.*<input [^>]*type="datetime-local" id="when" value="2026-12-28T20:00"/);
    expect(look('')).toContain('Tag und Uhrzeit wählen');
  });

  it('the sentence of an empty place is a heading: of the view where nothing else stands there, else of a part of it', () => {
    const look = (props: Partial<Parameters<typeof EmptyState>[0]>) => renderToStaticMarkup(createElement(EmptyState, { mark: 'seat', title: 'Noch keine Hand', ...props }));
    expect(look({ size: 'page' })).toContain('<h1 class="ui-title">Noch keine Hand</h1>');
    expect(look({})).toContain('<h2 class="ui-empty-title">Noch keine Hand</h2>');
    expect(look({ level: 3 })).toContain('<h3 class="ui-empty-title">Noch keine Hand</h3>');
  });

  it('an icon alone has a name', () => {
    expect(renderToStaticMarkup(createElement(IconButton, { icon: 'close', label: 'Schließen' }))).toContain('aria-label="Schließen"');
  });

  it('a choice is one stop for Tab, and what is locked stays in reach of the keyboard to say why', () => {
    const options = [
      { value: 5, label: '5/10' },
      { value: 10, label: '10/20' },
      { value: 25, label: '25/50', locked: 'Dafür brauchst du 5.000 Chips.' },
    ];
    const html = renderToStaticMarkup(createElement(Choice<number>, { options, value: 10, onChange: () => {}, label: 'Blinds' }));
    expect(html).toContain('role="radiogroup" aria-label="Blinds"');
    expect(count(html, 'tabindex="0"')).toBe(1);
    expect(html).toMatch(/aria-checked="true" tabindex="0"/);
    expect(html).toMatch(/aria-checked="false" aria-disabled="true" tabindex="-1"/);
    expect(html).not.toContain(' disabled=""');
    // Nothing chosen yet: the first one takes the focus.
    expect(count(renderToStaticMarkup(createElement(Choice<number>, { options, value: null, onChange: () => {}, label: 'Blinds' })), 'tabindex="0"')).toBe(1);
  });

  it('the main navigation leads to pages and is no row of tabs', () => {
    const items = [
      { value: 'casual', label: 'Casual' },
      { value: 'challenges', label: 'Challenges', news: 'Neue Challenges' },
    ];
    const html = renderToStaticMarkup(createElement(Nav<string>, { items, value: 'casual', onChange: () => {}, label: 'Hauptnavigation' }));
    expect(html).toMatch(/^<nav class="ui-nav" aria-label="Hauptnavigation">/);
    expect(count(html, 'aria-current="page"')).toBe(1);
    expect(html).not.toContain('role="tab');
    expect(html).toContain('Neue Challenges');
  });

  it('a field keeps its label and ties the error to the input', () => {
    const html = renderToStaticMarkup(createElement(Field, { id: 'code', label: 'Code', value: 'QA', onChange: () => {}, hint: 'Vier Zeichen.', error: 'Der Code passt zu keinem Tisch.' }));
    expect(html).toContain('for="code"');
    expect(html).toContain('aria-invalid="true" aria-describedby="code-below"');
    expect(html).toMatch(/id="code-below" role="alert">Der Code passt zu keinem Tisch\.</);
    expect(html).not.toContain('Vier Zeichen.');
  });

  it('progress shows real fields up to ten steps, then one bar, and always the numbers', () => {
    const five = renderToStaticMarkup(createElement(Progress, { value: 2, max: 5, label: 'Drilling' }));
    expect(count(five, '<i')).toBe(5);
    expect(count(five, 'is-lit')).toBe(2);
    expect(five).toContain('2/5');
    const hundred = renderToStaticMarkup(createElement(Progress, { value: 130, max: 100, label: 'Hände' }));
    expect(count(hundred, '<i')).toBe(1);
    expect(hundred).toContain('aria-valuenow="100"');
    expect(hundred).toContain('is-done');
  });
});
