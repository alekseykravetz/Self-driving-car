// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { ToolRail } from '../../../ts/ui/molecules/toolRail.js';

const MENU = (name: string, body: string): string => `
  <button class="rail-btn" data-menu="${name}"><app-icon></app-icon></button>
  <section class="tool-menu" data-menu="${name}" hidden>
    <button class="tool-menu-close"></button>${body}
  </section>`;

describe('ToolRail', () => {
  let host: HTMLElement;
  let rail: ToolRail;
  const button = (name: string): HTMLElement =>
    host.querySelector<HTMLElement>(`.rail-btn[data-menu="${name}"]`)!;
  const menu = (name: string): HTMLElement =>
    host.querySelector<HTMLElement>(`.tool-menu[data-menu="${name}"]`)!;

  beforeEach(() => {
    host = document.createElement('div');
    host.innerHTML =
      MENU('one', '<div class="controls-group" data-group="g"></div>') +
      MENU('two', '<div data-slot-name="s"><i></i></div>') +
      MENU('empty', '<div data-slot-name="t"></div>');
    document.body.replaceChildren(host);
    rail = new ToolRail(host);
    rail.init();
  });

  it('starts closed', () => {
    expect(rail.openMenu).toBeNull();
    expect(button('one').getAttribute('aria-expanded')).toBe('false');
  });

  it('opens one menu at a time and marks its button', () => {
    button('one').click();
    button('two').click();
    expect(rail.openMenu).toBe('two');
    expect(menu('one').hidden).toBe(true);
    expect(menu('two').hidden).toBe(false);
    expect(button('one').getAttribute('aria-expanded')).toBe('false');
    expect(button('two').getAttribute('aria-expanded')).toBe('true');
    expect(button('two').querySelector('[animate]')).not.toBeNull();
    expect(button('one').querySelector('[animate]')).toBeNull();
  });

  it('closes with the same button and with the ✕, which returns the focus', () => {
    button('one').click();
    button('one').click();
    expect(rail.openMenu).toBeNull();

    button('one').click();
    menu('one').querySelector<HTMLElement>('.tool-menu-close')!.click();
    expect(rail.openMenu).toBeNull();
    expect(document.activeElement).toBe(button('one'));
  });

  it('stays open on a click elsewhere', () => {
    button('one').click();
    document.body.click();
    expect(rail.openMenu).toBe('one');
  });

  it('hides the button of a menu with nothing to show', () => {
    rail.sync();
    expect(button('one').hidden).toBe(false);
    expect(button('two').hidden).toBe(false);
    expect(button('empty').hidden).toBe(true);

    button('one').click();
    host.querySelector<HTMLElement>('[data-group="g"]')!.style.display = 'none';
    rail.sync();
    expect(button('one').hidden).toBe(true);
    expect(rail.openMenu).toBeNull();

    host.querySelector<HTMLElement>('[data-group="g"]')!.style.display = '';
    rail.sync();
    expect(button('one').hidden).toBe(false);
  });
});
