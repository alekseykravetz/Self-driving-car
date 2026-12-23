// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { fillSlots, takeChildren } from '../../../ts/ui/atoms/slots.js';

const host = (markup: string): HTMLElement => {
  const el = document.createElement('div');
  el.innerHTML = markup;
  return el;
};

describe('slots', () => {
  it('moves the page children into the slots they name, in page order', () => {
    const el = host(
      '<i data-slot="b">1</i><i data-slot="a">2</i><i data-slot="b">3</i>',
    );
    const first = el.firstElementChild;
    const children = takeChildren(el);
    expect(el.childNodes).toHaveLength(0);

    el.innerHTML = '<p data-slot-name="a"></p><p data-slot-name="b"></p>';
    fillSlots(el, children);
    expect(el.querySelector('[data-slot-name="a"]')!.textContent).toBe('2');
    expect(el.querySelector('[data-slot-name="b"]')!.textContent).toBe('13');
    // The same element, not a copy: its state and listeners stay.
    expect(el.querySelector('[data-slot-name="b"]')!.firstChild).toBe(first);
  });

  it.each(['<i data-slot="nope"></i>', '<i></i>'])(
    'refuses a child without a matching slot: %s',
    (markup) => {
      const children = takeChildren(host(markup));
      expect(() =>
        fillSlots(host('<p data-slot-name="a"></p>'), children),
      ).toThrow(/no such slot \(it has: a\)/);
    },
  );
});
