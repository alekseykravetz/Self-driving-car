// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { WorldSetupElement } from '../../../ts/ui/organisms/worldSetup.js';

function createElement(): WorldSetupElement {
  const el = new WorldSetupElement();
  document.body.appendChild(el);
  el.connectedCallback();
  return el;
}

describe('WorldSetupElement', () => {
  let el: WorldSetupElement;

  beforeEach(() => {
    el = createElement();
  });

  afterEach(() => {
    document.body.removeChild(el);
  });

  it('constructed with modeControls and assetSelectors', () => {
    expect(el.id).toBe('topControls');
    expect(el.borderMode).toBe('damage');
    expect(el.trackingMode).toBe('best');
    expect(el.viewportMode).toBe('mouse');
  });

  it('connectedCallback renders and initializes mode controls', () => {
    const borderBtns = el.querySelectorAll(
      '#borderModeNone, #borderModeDamage, #borderModeCollision',
    );
    expect(borderBtns.length).toBe(3);

    const trackBtns = el.querySelectorAll(
      '#trackModeNone, #trackModeBest, #trackModeKeys',
    );
    expect(trackBtns.length).toBe(3);

    const viewportBtns = el.querySelectorAll(
      '#viewportModeMouse, #viewportModeTouchpad',
    );
    expect(viewportBtns.length).toBe(2);
  });

  it('delegates borderMode', () => {
    expect(el.borderMode).toBe('damage');

    el.querySelector<HTMLButtonElement>('#borderModeCollision')!.click();
    expect(el.borderMode).toBe('collision');
  });

  it('delegates trackingMode', () => {
    expect(el.trackingMode).toBe('best');

    el.querySelector<HTMLButtonElement>('#trackModeNone')!.click();
    expect(el.trackingMode).toBe('none');
  });

  it('delegates viewportMode', () => {
    expect(el.viewportMode).toBe('mouse');

    el.querySelector<HTMLButtonElement>('#viewportModeTouchpad')!.click();
    expect(el.viewportMode).toBe('touchpad');
  });

  it('showCameraDebug defaults to false', () => {
    expect(el.showCameraDebug).toBe(false);
  });

  it('hideCameraDebug hides debug groups', () => {
    el.hideCameraDebug();

    const debugGroup = el.querySelector('[data-group="debug"]') as HTMLElement;
    expect(debugGroup.style.display).toBe('none');

    const debugSep = el.querySelector(
      '[data-group="debug-sep"]',
    ) as HTMLElement;
    expect(debugSep.style.display).toBe('none');
  });

  it('setBorderModeListener receives border mode changes', () => {
    const listener = vi.fn();
    el.setBorderModeListener(listener);

    el.querySelector<HTMLButtonElement>('#borderModeNone')!.click();
    expect(listener).toHaveBeenCalledWith('none');
  });

  it('setTrackingMode sets tracking mode programmatically', () => {
    el.setTrackingMode('keys');
    expect(el.trackingMode).toBe('keys');
  });

  it('hideGroups hides elements with matching data-group', () => {
    el.hideGroups('borders', 'tracking');

    const borderGroup = el.querySelector(
      '[data-group="borders"]',
    ) as HTMLElement;
    expect(borderGroup.style.display).toBe('none');

    const trackingGroup = el.querySelector(
      '[data-group="tracking"]',
    ) as HTMLElement;
    expect(trackingGroup.style.display).toBe('none');
  });

  it('showOnlyGroups hides every other group', () => {
    el.showOnlyGroups('viewport');

    const viewportGroup = el.querySelector(
      '[data-group="viewport"]',
    ) as HTMLElement;
    const bordersGroup = el.querySelector(
      '[data-group="borders"]',
    ) as HTMLElement;
    const trackingSeparator = el.querySelector(
      '[data-group="tracking-sep"]',
    ) as HTMLElement;

    expect(viewportGroup.style.display).toBe('');
    expect(bordersGroup.style.display).toBe('none');
    expect(trackingSeparator.style.display).toBe('none');
  });
});

describe('the tool rail around the page toolbars', () => {
  const railButton = (setup: WorldSetupElement, menu: string): HTMLElement =>
    setup.querySelector<HTMLElement>(`.rail-btn[data-menu="${menu}"]`)!;

  /** A <world-setup> with one stand-in toolbar per slot. */
  function createWithToolbars(...slots: string[]): WorldSetupElement {
    const setup = new WorldSetupElement();
    for (const slot of slots) {
      const toolbar = document.createElement('div');
      toolbar.id = `toolbar-${slot}`;
      toolbar.dataset.slot = slot;
      setup.append(toolbar);
    }
    document.body.append(setup);
    return setup;
  }

  it('places the children in its menus and its bar, and keeps them when moved', () => {
    const setup = createWithToolbars('layers', 'view', 'keys', 'playback');
    const parents = (): (string | undefined)[] =>
      ['layers', 'view', 'keys', 'playback'].map(
        (slot) =>
          setup
            .querySelector(`#toolbar-${slot}`)
            ?.closest<HTMLElement>('.tool-menu, .playback-bar')?.dataset.menu ??
          setup.querySelector(`#toolbar-${slot}`)?.parentElement?.className,
      );
    expect(parents()).toEqual(['layers', 'view', 'keys', 'playback-slot']);

    const box = document.createElement('div');
    document.body.append(box);
    box.append(setup);
    expect(parents()).toEqual(['layers', 'view', 'keys', 'playback-slot']);
    box.remove();
  });

  it('has a rail button only for a menu the page fills', () => {
    const el = createWithToolbars();
    expect(railButton(el, 'layers').hidden).toBe(true);
    expect(railButton(el, 'follow').hidden).toBe(false);
    el.hideGroups('tracking', 'tracking-sep');
    expect(railButton(el, 'follow').hidden).toBe(true);
    el.remove();

    const setup = createWithToolbars('layers');
    expect(railButton(setup, 'layers').hidden).toBe(false);
    setup.remove();
  });

  it('ignores a collapsed flag stored by an earlier version', () => {
    const getItem = vi.fn(() => '1');
    vi.stubGlobal('localStorage', { getItem, setItem: vi.fn() });
    const setup = createWithToolbars();
    expect(setup.querySelector('.toolbar-collapse-btn')).toBeNull();
    expect(railButton(setup, 'settings').hidden).toBe(false);
    setup.remove();
    vi.unstubAllGlobals();
  });

  it('offers the draw interval only next to a loop toolbar, within 1 to 60', () => {
    const group = (setup: WorldSetupElement): string =>
      setup.querySelector<HTMLElement>('[data-group="performance"]')!.style
        .display;
    const el = createWithToolbars();
    expect(group(el)).toBe('none');
    el.remove();

    const setup = createWithToolbars('playback');
    expect(group(setup)).toBe('');
    const chosen = vi.fn();
    setup.setRenderIntervalListener(chosen);
    const input = setup.querySelector<HTMLInputElement>(
      '#settingRenderInterval',
    )!;
    for (const typed of ['7', '500', '']) {
      input.value = typed;
      input.dispatchEvent(new Event('change'));
    }
    expect(chosen.mock.calls).toEqual([[7], [60], [1]]);
    setup.setRenderInterval(4);
    expect(input.value).toBe('4');
    expect(chosen).toHaveBeenCalledTimes(3);
    setup.remove();
  });

  it('shows the freeze setting only to a page that listens for it', () => {
    const setup = createWithToolbars();
    const byId = (id: string): HTMLInputElement =>
      setup.querySelector<HTMLInputElement>(`#${id}`)!;
    const group = setup.querySelector<HTMLElement>('[data-group="freeze"]')!;
    const row = setup.querySelector<HTMLElement>('[data-freeze-range]')!;
    expect(group.style.display).toBe('none');

    const changed = vi.fn();
    setup.setFreezeListener(changed);
    expect(group.style.display).toBe('');
    expect(row.hidden).toBe(true);

    byId('settingFreeze').click();
    expect(row.hidden).toBe(false);
    for (const typed of ['600', '5', '99999', '']) {
      byId('settingIdleRange').value = typed;
      byId('settingIdleRange').dispatchEvent(new Event('change'));
    }
    expect(
      changed.mock.calls.map(([s]: { enabled: boolean; range: number }[]) => [
        s.enabled,
        s.range,
      ]),
    ).toEqual([
      [true, 1000],
      [true, 600],
      [true, 200],
      [true, 20000],
      [true, 1000],
    ]);

    // From the page: shown, not reported.
    setup.setFreeze({ enabled: false, range: 3000 });
    expect(byId('settingFreeze').checked).toBe(false);
    expect(byId('settingIdleRange').value).toBe('3000');
    expect(row.hidden).toBe(true);
    expect(changed).toHaveBeenCalledTimes(5);
    setup.remove();
  });

  it('hides the controls for a page that listens, and closes what is open', () => {
    const setup = createWithToolbars('playback');
    const button = setup.querySelector<HTMLButtonElement>('#hideControlsBtn')!;
    const menu = setup.querySelector<HTMLElement>('.tool-menu')!;
    const picker = setup.querySelector<HTMLElement>('#worldPicker')!;
    expect(button.hidden).toBe(true);

    const changed = vi.fn();
    setup.setControlsHiddenListener(changed);
    expect(button.hidden).toBe(false);
    expect(setup.controlsHidden).toBe(false);
    setup.querySelector<HTMLButtonElement>('.rail-btn')!.click();
    picker.hidden = false;
    expect(menu.hidden).toBe(false);

    button.click();
    expect(setup.controlsHidden).toBe(true);
    expect(setup.classList.contains('controls-hidden')).toBe(true);
    expect(menu.hidden).toBe(true);
    expect(picker.hidden).toBe(true);
    expect(button.textContent).toBe('Show controls');
    expect(button.getAttribute('aria-pressed')).toBe('true');

    button.click();
    expect(setup.classList.contains('controls-hidden')).toBe(false);
    expect(button.textContent).toBe('Hide controls');
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(changed.mock.calls).toEqual([[true], [false]]);
    setup.remove();
  });

  it('shows the quick action only while the controls are hidden', () => {
    const setup = createWithToolbars('playback');
    const action = setup.querySelector<HTMLButtonElement>('#quickActionBtn')!;
    const toggle = setup.querySelector<HTMLButtonElement>('#hideControlsBtn')!;
    toggle.click();
    expect(action.hidden).toBe(true); // Nobody would hear it.
    toggle.click();

    const act = vi.fn();
    setup.setQuickAction('dna', 'Next gen');
    setup.setQuickActionListener(act);
    expect(action.hidden).toBe(true);
    toggle.click();
    expect(action.hidden).toBe(false);
    expect(action.textContent?.trim()).toBe('Next gen');
    expect(action.querySelector('app-icon')?.getAttribute('name')).toBe('dna');
    action.click();
    expect(act).toHaveBeenCalledTimes(1);
    toggle.click();
    expect(action.hidden).toBe(true);
    setup.remove();
  });
});
