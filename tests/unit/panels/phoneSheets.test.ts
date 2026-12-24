// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PhoneNavElement } from '../../../ts/ui/molecules/phoneNav.js';
import { LayoutToolbarElement } from '../../../ts/ui/molecules/layoutToolbar.js';
import { PhoneSheets } from '../../../ts/ui/organisms/phoneSheets.js';
import { TrafficPanelElement } from '../../../ts/ui/organisms/trafficPanel.js';
import { WorldSetupElement } from '../../../ts/ui/organisms/worldSetup.js';

describe('PhoneSheets', () => {
  let nav: PhoneNavElement;
  let setup: WorldSetupElement;
  let panel: TrafficPanelElement;
  let sheets: PhoneSheets;
  const run = vi.fn();
  const press = (id: string): void =>
    nav.querySelector<HTMLElement>(`[data-nav="${id}"]`)!.click();
  const selected = (): (string | undefined)[] =>
    [...nav.querySelectorAll<HTMLElement>('[aria-pressed="true"]')].map(
      (button) => button.dataset.nav,
    );
  const rail = (): HTMLElement => setup.querySelector('.tool-rail')!;
  /** Which sheets are open. */
  const open = (): string[] => [
    ...(panel.classList.contains('sheet-open') ? ['panel'] : []),
    ...(rail().classList.contains('sheet-open') ? ['tools'] : []),
    ...(setup.openMenu ? [setup.openMenu] : []),
  ];

  beforeEach(() => {
    run.mockClear();
    nav = new PhoneNavElement();
    setup = new WorldSetupElement();
    const view = new LayoutToolbarElement();
    view.dataset.slot = 'view';
    setup.append(view);
    panel = new TrafficPanelElement();
    document.body.replaceChildren(nav, setup, panel);
    sheets = new PhoneSheets(
      nav,
      setup,
      [
        { id: 'spawn', icon: 'plus', label: 'Spawn', tab: 'spawn' },
        { id: 'cars', icon: 'car', label: 'Cars', tab: 'cars' },
        { id: 'follow', icon: 'trophy', label: 'Follow', menu: 'follow' },
        { id: 'add', icon: 'car', label: 'Add', primary: true, run },
      ],
      { element: panel, selectTab: (tab) => panel.selectTab(tab) },
    );
  });

  it('adds Tools after the buttons of the page', () => {
    expect(
      [...nav.querySelectorAll<HTMLElement>('[data-nav]')].map(
        (b) => b.dataset.nav,
      ),
    ).toEqual(['spawn', 'cars', 'follow', 'add', 'tools']);
    expect(open()).toEqual([]);
    expect(selected()).toEqual([]);
  });

  it('a tab button opens the panel on its tab, and closes it', () => {
    press('cars');
    expect(open()).toEqual(['panel']);
    expect(panel.selectedTab).toBe('cars');
    expect(selected()).toEqual(['cars']);
    press('spawn');
    expect(open()).toEqual(['panel']);
    expect(panel.selectedTab).toBe('spawn');
    press('spawn');
    expect(open()).toEqual([]);
    expect(selected()).toEqual([]);
    expect(panel.selectedTab).toBe('spawn');
  });

  it('the panel closes with its own button', () => {
    press('cars');
    panel.querySelector<HTMLElement>('.sheet-close')!.click();
    expect(open()).toEqual([]);
  });

  it('Tools leads to a menu, back, and out', () => {
    press('tools');
    expect(open()).toEqual(['tools']);
    rail().querySelector<HTMLElement>('[data-menu="view"]')!.click();
    expect(open()).toEqual(['view']);
    expect(selected()).toEqual(['tools']);
    setup
      .querySelector<HTMLElement>('[data-menu="view"] .tool-menu-back')!
      .click();
    expect(open()).toEqual(['tools']);
    rail().querySelector<HTMLElement>('.tool-menu-close')!.click();
    expect(open()).toEqual([]);
    press('tools');
    rail().querySelector<HTMLElement>('[data-menu="view"]')!.click();
    press('tools');
    expect(open()).toEqual([]);
  });

  it('a menu can have a button of its own', () => {
    press('follow');
    expect(open()).toEqual(['follow']);
    expect(selected()).toEqual(['follow']);
    press('follow');
    expect(open()).toEqual([]);
  });

  it('one sheet at a time', () => {
    press('cars');
    press('tools');
    expect(open()).toEqual(['tools']);
    press('cars');
    expect(open()).toEqual(['panel']);
    press('follow');
    expect(open()).toEqual(['follow']);
  });

  it('the main action runs at once and leaves the sheet alone', () => {
    press('cars');
    press('add');
    expect(run).toHaveBeenCalledTimes(1);
    expect(open()).toEqual(['panel']);
    expect(selected()).toEqual(['cars']);
  });

  it('hiding the controls closes the sheet', () => {
    setup.setControlsHiddenListener(() => {});
    press('cars');
    setup.querySelector<HTMLElement>('#hideControlsBtn')!.click();
    expect(open()).toEqual([]);
  });

  it('shows the resting button while nothing is open', () => {
    sheets.setResting('spawn');
    expect(selected()).toEqual(['spawn']);
    press('tools');
    expect(selected()).toEqual(['tools']);
    sheets.close();
    expect(selected()).toEqual(['spawn']);
  });

  it('tells when the panel opens and closes', () => {
    const states: boolean[] = [];
    sheets.setPanelChangeListener(() => states.push(sheets.panelOpen));
    press('cars');
    press('tools');
    expect(states).toEqual([true, false]);
  });
});
