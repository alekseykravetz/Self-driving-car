// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToolOptionsElement } from '../../../ts/ui/molecules/toolOptions.js';

const ONE_WAY = {
  id: 'keyO',
  label: 'One-way',
  key: 'O',
  title: 'One-way roads',
};
const TUNNEL = { id: 'keyT', label: 'Open tunnel', key: 'T', title: 'Tunnel' };

describe('<tool-options>', () => {
  let el: ToolOptionsElement;
  const button = (id: string): HTMLElement =>
    el.querySelector<HTMLElement>(`[data-option="${id}"]`)!;

  beforeEach(() => {
    el = new ToolOptionsElement();
    document.body.append(el);
    el.setOptions([ONE_WAY, TUNNEL]);
  });

  afterEach(() => el.remove());

  it('shows each option with its key, and takes no id', () => {
    expect(button('keyO').textContent).toMatch(/One-way\s+O/);
    expect(button('keyT').textContent).toMatch(/Open tunnel\s+T/);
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
    expect(listener).toHaveBeenLastCalledWith('keyO', true);
    expect(button('keyO').classList.contains('active')).toBe(false);

    el.setActive('keyO', true);
    button('keyO').querySelector('kbd')!.click();
    expect(listener).toHaveBeenLastCalledWith('keyO', false);
  });

  it('says to a screen reader whether an option is on', () => {
    expect(button('keyO').getAttribute('aria-pressed')).toBe('false');
    el.setActive('keyO', true);
    expect(button('keyO').getAttribute('aria-pressed')).toBe('true');
    expect(button('keyT').getAttribute('aria-pressed')).toBe('false');
    expect(() => el.setActive('other', true)).not.toThrow();
  });
});
