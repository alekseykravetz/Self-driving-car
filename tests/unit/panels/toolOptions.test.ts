// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToolOptionsElement } from '../../../ts/ui/molecules/toolOptions.js';

const ONE_WAY = {
  id: 'keyO',
  label: 'One-way',
  key: 'O',
  title: 'One-way roads',
  toggle: true,
};
const START = { id: 'keyS', label: 'Path start', key: 'S', title: 'Start' };

describe('<tool-options>', () => {
  let el: ToolOptionsElement;
  const button = (id: string): HTMLElement =>
    el.querySelector<HTMLElement>(`[data-option="${id}"]`)!;

  beforeEach(() => {
    el = new ToolOptionsElement();
    document.body.append(el);
    el.setOptions([ONE_WAY, START]);
  });

  afterEach(() => el.remove());

  it('shows each option with its key, and takes no id', () => {
    expect(button('keyO').textContent).toMatch(/One-way\s+O/);
    expect(button('keyS').textContent).toMatch(/Path start\s+S/);
    expect(el.querySelectorAll('[id]')).toHaveLength(0);
  });

  it('is hidden for a tool without options', () => {
    expect(el.hidden).toBe(false);
    el.setOptions([]);
    expect(el.hidden).toBe(true);
    expect(el.querySelectorAll('button')).toHaveLength(0);
    el.setOptions([ONE_WAY]);
    expect(el.hidden).toBe(false);
  });

  it('a press asks for the other state and changes nothing itself', () => {
    const listener = vi.fn();
    el.setPressListener(listener);
    button('keyO').click();
    expect(listener).toHaveBeenLastCalledWith('keyO', true, false);
    expect(button('keyO').classList.contains('active')).toBe(false);

    el.setActive('keyO', true);
    button('keyO').querySelector('kbd')!.click();
    expect(listener).toHaveBeenLastCalledWith('keyO', false, false);
  });

  it('tells a mouse click from a tap and from the keyboard', () => {
    const listener = vi.fn();
    el.setPressListener(listener);
    for (const pointerType of ['mouse', 'touch', '']) {
      const click = new MouseEvent('click', { bubbles: true });
      Object.defineProperty(click, 'pointerType', { value: pointerType });
      button('keyS').dispatchEvent(click);
    }
    expect(listener.mock.calls.map((call) => call[2])).toEqual([
      true,
      false,
      false,
    ]);
  });

  it('only an option that stays on has a pressed state', () => {
    expect(button('keyO').getAttribute('aria-pressed')).toBe('false');
    expect(button('keyS').hasAttribute('aria-pressed')).toBe(false);
    el.setActive('keyO', true);
    el.setActive('keyS', true);
    expect(button('keyO').getAttribute('aria-pressed')).toBe('true');
    expect(button('keyS').hasAttribute('aria-pressed')).toBe(false);
    expect(button('keyS').classList.contains('active')).toBe(true);
    expect(() => el.setActive('other', true)).not.toThrow();
  });
});
