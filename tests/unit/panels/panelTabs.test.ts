// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PanelTabs } from '../../../ts/ui/molecules/panelTabs.js';

let host: HTMLElement;

beforeEach(() => {
  host = document.createElement('div');
  host.innerHTML = `
    <div>
      <button data-tab="a">A</button>
      <button data-tab="b">B</button>
    </div>
    <section data-tab-panel="a"></section>
    <section data-tab-panel="b"></section>`;
});

const tab = (id: string): HTMLButtonElement =>
  host.querySelector<HTMLButtonElement>(`[data-tab="${id}"]`)!;
const panel = (id: string): HTMLElement =>
  host.querySelector<HTMLElement>(`[data-tab-panel="${id}"]`)!;

describe('PanelTabs', () => {
  it('starts on the first tab and shows one section at a time', () => {
    const tabs = new PanelTabs(host);
    expect(tabs.selected).toBe('a');
    expect([panel('a').hidden, panel('b').hidden]).toEqual([false, true]);

    tab('b').click();
    expect(tabs.selected).toBe('b');
    expect([panel('a').hidden, panel('b').hidden]).toEqual([true, false]);
  });

  it('reports a change, from a click or from code, once', () => {
    const tabs = new PanelTabs(host);
    const changed = vi.fn();
    tabs.setChangeListener(changed);
    tab('a').click();
    expect(changed).not.toHaveBeenCalled();
    tab('b').click();
    tab('b').click();
    tabs.select('a');
    tabs.select('no such tab');
    expect(changed.mock.calls).toEqual([['b'], ['a']]);
    expect(tabs.selected).toBe('a');
  });

  it('describes itself as tabs, all of them in the Tab-key order', () => {
    new PanelTabs(host);
    expect(tab('a').parentElement!.getAttribute('role')).toBe('tablist');
    for (const id of ['a', 'b']) {
      expect(tab(id).getAttribute('role')).toBe('tab');
      expect(tab(id).getAttribute('aria-controls')).toBe(panel(id).id);
      expect(tab(id).tabIndex).toBe(0);
      expect(panel(id).getAttribute('role')).toBe('tabpanel');
      expect(panel(id).getAttribute('aria-labelledby')).toBe(tab(id).id);
    }
    expect(tab('a').getAttribute('aria-selected')).toBe('true');
    expect(tab('b').getAttribute('aria-selected')).toBe('false');
  });

  it('refuses a tab without a section', () => {
    panel('b').remove();
    expect(() => new PanelTabs(host)).toThrow('"b"');
  });
});
