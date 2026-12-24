import type { BorderMode } from '../../simulation/types.js';
import { ToolbarModeControls } from '../molecules/modeControls.js';
import type { TrackingMode } from '../../simulation/types.js';
import type { ToolbarViewportMode } from '../molecules/modeControls.js';
import { ToolbarAssetSelectors } from './assetSelectors.js';
import type { UnifiedWorldEntry } from '../../store/types.js';
import type { CarInfo } from '../../car/car.js';
import type { IconName } from '../atoms/iconRegistry.js';
import { fillSlots, takeChildren } from '../atoms/slots.js';
import { readNumInput, wireNumInputRows } from '../molecules/numInputRow.js';
import { ToolRail } from '../molecules/toolRail.js';
import { WORLD_SETUP_TEMPLATE } from './worldSetupTemplate.js';

/** Whether far cars are frozen, and beyond which distance (world pixels). */
export interface FreezeState {
  enabled: boolean;
  range: number;
}

/**
 * <world-setup> — the frame of a simulator page's controls: the world and car
 * buttons at the top, the tool rail with its menus, and the playback bar.
 *
 * It owns the modes and the pickers. The other toolbars are its children in
 * the page HTML, each with a `data-slot` (`layers`, `view`, `keys` or
 * `playback`), and it places them in its menus and its bar. A page lists only
 * the ones it has; a menu with nothing in it has no rail button.
 */
export class WorldSetupElement extends HTMLElement {
  #modeControls: ToolbarModeControls;
  #assetSelectors: ToolbarAssetSelectors;
  #toolRail: ToolRail;
  #_showCameraDebug: boolean = false;
  #onRenderIntervalChange: ((interval: number) => void) | null = null;
  #onFreezeChange: ((state: FreezeState) => void) | null = null;
  #controlsHidden = false;
  #onControlsHiddenChange: ((hidden: boolean) => void) | null = null;
  #onQuickAction: (() => void) | null = null;

  /** Rendered once: a reconnect keeps the DOM, state and listeners. */
  #rendered = false;

  constructor() {
    super();
    this.#modeControls = new ToolbarModeControls(this);
    this.#assetSelectors = new ToolbarAssetSelectors(this);
    this.#toolRail = new ToolRail(this);
  }

  connectedCallback(): void {
    // The pickers close on a click anywhere on the page: that listener lives
    // outside this element, so it follows connect / disconnect.
    this.#assetSelectors.connect();
    if (this.#rendered) return;
    this.#rendered = true;
    this.id = 'topControls';
    const toolbars = takeChildren(this);
    this.innerHTML = WorldSetupElement.template;
    fillSlots(this, toolbars);
    this.#modeControls.init();
    this.#initRenderInterval();
    this.#initFreeze();
    this.#initHideControls();

    // The import dialog opens over the page: do not leave the picker behind it.
    const worldPicker = this.querySelector<HTMLElement>('#worldPicker');
    this.querySelector('#openOsmPanelBtn')?.addEventListener('click', () => {
      if (worldPicker) worldPicker.hidden = true;
    });

    const debugCb = this.querySelector(
      '#showCameraDebug',
    ) as HTMLInputElement | null;
    if (debugCb) {
      this.#_showCameraDebug = debugCb.checked;
      debugCb.addEventListener('change', () => {
        this.#_showCameraDebug = debugCb.checked;
      });
    }

    this.#toolRail.init();
    // The draw interval belongs to the loop: no loop toolbar, no setting.
    if (!toolbars.some((el) => el.getAttribute('data-slot') === 'playback')) {
      this.hideGroups('performance', 'performance-sep');
    }
    this.#toolRail.sync();
  }

  #initRenderInterval(): void {
    const group = this.querySelector('[data-group="performance"]');
    const input = this.querySelector<HTMLInputElement>(
      '#settingRenderInterval',
    );
    if (!group || !input) return;
    wireNumInputRows(group);
    input.addEventListener('change', () => {
      const typed = readNumInput(input, 1, true);
      const interval = Math.min(60, Math.max(1, typed));
      input.value = String(interval);
      this.#onRenderIntervalChange?.(interval);
    });
  }

  #initFreeze(): void {
    const group = this.querySelector('[data-group="freeze"]');
    const enabled = this.querySelector<HTMLInputElement>('#settingFreeze');
    const range = this.querySelector<HTMLInputElement>('#settingIdleRange');
    if (!group || !enabled || !range) return;
    wireNumInputRows(group);
    const report = (): void => {
      const typed = readNumInput(range, 1000, true);
      const state = {
        enabled: enabled.checked,
        range: Math.min(20000, Math.max(200, typed)),
      };
      this.setFreeze(state);
      this.#onFreezeChange?.(state);
    };
    enabled.addEventListener('change', report);
    range.addEventListener('change', report);
  }

  #initHideControls(): void {
    this.querySelector('#hideControlsBtn')?.addEventListener('click', () => {
      this.#setControlsHidden(!this.#controlsHidden);
      this.#onControlsHiddenChange?.(this.#controlsHidden);
    });
    this.querySelector('#quickActionBtn')?.addEventListener('click', () =>
      this.#onQuickAction?.(),
    );
  }

  #setControlsHidden(hidden: boolean): void {
    this.#controlsHidden = hidden;
    this.classList.toggle('controls-hidden', hidden);
    if (hidden) {
      this.#toolRail.close();
      this.querySelectorAll<HTMLElement>('.asset-popover').forEach(
        (picker) => (picker.hidden = true),
      );
    }
    const button = this.querySelector<HTMLElement>('#hideControlsBtn');
    if (button) {
      const verb = button.querySelector('.bar-btn-verb');
      if (verb) verb.textContent = hidden ? 'Show' : 'Hide';
      button.setAttribute('aria-pressed', String(hidden));
    }
    this.#syncQuickAction();
  }

  /** The action is in the bar only while its own button is hidden. */
  #syncQuickAction(): void {
    const button = this.querySelector<HTMLElement>('#quickActionBtn');
    if (button) button.hidden = !this.#controlsHidden || !this.#onQuickAction;
  }

  disconnectedCallback(): void {
    this.#assetSelectors.disconnect();
  }

  get borderMode(): BorderMode {
    return this.#modeControls.borderMode;
  }

  get trackingMode(): TrackingMode {
    return this.#modeControls.trackingMode;
  }

  get trackingCarIndex(): number {
    return this.#modeControls.trackingCarIndex;
  }

  get viewportMode(): ToolbarViewportMode {
    return this.#modeControls.viewportMode;
  }

  get showCameraDebug(): boolean {
    return this.#_showCameraDebug;
  }

  hideCameraDebug(): void {
    this.hideGroups('debug', 'debug-sep');
  }

  setBorderModeListener(listener: (mode: BorderMode) => void): void {
    this.#modeControls.setBorderModeListener(listener);
  }

  setTrackingModeListener(listener: (mode: TrackingMode) => void): void {
    this.#modeControls.setTrackingModeListener(listener);
  }

  setTrackingCarListener(listener: (index: number) => void): void {
    this.#modeControls.setTrackingCarListener(listener);
  }

  setTrackingCarDisplay(index: number, count: number, name?: string): void {
    this.#modeControls.setTrackingCarDisplay(index, count, name);
  }

  setTrackingMode(mode: TrackingMode): void {
    this.#modeControls.setTrackingMode(mode);
  }

  setViewportModeListener(listener: (mode: ToolbarViewportMode) => void): void {
    this.#modeControls.setViewportModeListener(listener);
  }

  /** The user chose to draw one of every `interval` frames (1 to 60). */
  setRenderIntervalListener(listener: (interval: number) => void): void {
    this.#onRenderIntervalChange = listener;
  }

  /** Show the draw interval in the Settings menu. */
  setRenderInterval(interval: number): void {
    const input = this.querySelector<HTMLInputElement>(
      '#settingRenderInterval',
    );
    if (input) input.value = String(interval);
  }

  /**
   * The user switched the freezing of far cars, or set its distance (world
   * pixels, 200 to 20000). A page that listens gets the setting; the others
   * have nothing to freeze and do not show it.
   */
  setFreezeListener(listener: (state: FreezeState) => void): void {
    this.#onFreezeChange = listener;
    this.querySelectorAll<HTMLElement>(
      '[data-group="freeze"], [data-group="freeze-sep"]',
    ).forEach((el) => (el.style.display = ''));
    this.#toolRail.sync();
  }

  /** Show the freeze setting in the Settings menu. */
  setFreeze({ enabled, range }: FreezeState): void {
    const box = this.querySelector<HTMLInputElement>('#settingFreeze');
    if (box) box.checked = enabled;
    const input = this.querySelector<HTMLInputElement>('#settingIdleRange');
    if (input) input.value = String(range);
    const row = this.querySelector<HTMLElement>('[data-freeze-range]');
    if (row) row.hidden = !enabled;
  }

  /** Only the playback bar is shown. Not stored: a reload shows everything. */
  get controlsHidden(): boolean {
    return this.#controlsHidden;
  }

  /**
   * The user hid the controls or brought them back. The button is there only
   * for a page that listens, because the page hides its side panel itself.
   */
  setControlsHiddenListener(listener: (hidden: boolean) => void): void {
    this.#onControlsHiddenChange = listener;
    const button = this.querySelector<HTMLElement>('#hideControlsBtn');
    if (button) button.hidden = false;
  }

  /** The page's main action, in the bar while the controls are hidden. */
  setQuickAction(icon: IconName, label: string): void {
    const button = this.querySelector('#quickActionBtn');
    button?.querySelector('app-icon')?.setAttribute('name', icon);
    const name = button?.querySelector('span');
    if (name) name.textContent = label;
  }

  setQuickActionListener(listener: () => void): void {
    this.#onQuickAction = listener;
    this.#syncQuickAction();
  }

  /** The open tool menu's name, or null. */
  get openMenu(): string | null {
    return this.#toolRail.openMenu;
  }

  /** Phones: the list of the tool menus is open as a sheet. */
  get toolsOpen(): boolean {
    return this.#toolRail.toolsOpen;
  }

  /** Phones: open the list of the tool menus, or one menu. */
  openTools(menu?: string): void {
    if (menu) this.#toolRail.open(menu);
    else this.#toolRail.openTools();
  }

  closeTools(): void {
    this.#toolRail.close();
  }

  /** Hear of every menu or list of menus that opens or closes. */
  setToolsChangeListener(listener: () => void): void {
    this.#toolRail.setChangeListener(listener);
  }

  showWorldEditorActions(): void {
    this.querySelectorAll<HTMLElement>('.world-editor-action').forEach((el) => {
      el.style.display = '';
    });
  }

  configureSelectors(opts: {
    carMode?: 'multi' | 'single';
    selectOnWorldFileLoad?: boolean;
    onWorldSelected?: (entry: UnifiedWorldEntry | null) => void;
    onCarsSelected?: (cars: CarInfo[]) => void;
  }): void {
    this.#assetSelectors.configureSelectors(opts);
  }

  setCarSelectorMode(mode: 'multi' | 'single'): void {
    this.#assetSelectors.setCarSelectorMode(mode);
  }

  hideSelectedCarRow(): void {
    this.#assetSelectors.hideSelectedCarRow();
  }

  hideSelectedWorldRow(): void {
    this.#assetSelectors.hideSelectedWorldRow();
  }

  getSelectedCars(): CarInfo[] {
    return this.#assetSelectors.getSelectedCars();
  }

  refreshWorldList(): void {
    this.#assetSelectors.refreshWorldList();
  }

  refreshCarList(): void {
    this.#assetSelectors.refreshCarList();
  }

  hideGroups(...groups: string[]): void {
    for (const name of groups) {
      const el = this.querySelector(`[data-group="${name}"]`);
      if (el) (el as HTMLElement).style.display = 'none';
    }
    this.#toolRail.sync();
  }

  showOnlyGroups(...groups: string[]): void {
    const visibleGroups = new Set(groups);
    this.querySelectorAll<HTMLElement>('[data-group]').forEach((el) => {
      el.style.display = visibleGroups.has(el.dataset.group ?? '')
        ? ''
        : 'none';
    });
    this.#toolRail.sync();
  }

  static readonly template = WORLD_SETUP_TEMPLATE;
}

customElements.define('world-setup', WorldSetupElement);
