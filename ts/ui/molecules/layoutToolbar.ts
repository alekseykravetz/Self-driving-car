import type { LayoutMode } from '../../simulation/types.js';
import { LAYOUT_TOOLBAR_TEMPLATE } from './layoutToolbarTemplate.js';

export class LayoutToolbarElement extends HTMLElement {
  #_layoutMode: LayoutMode = 'topview-big';
  #_showCameraView: boolean = true;
  #_showVisualizer: boolean = true;
  #_showMiniMap: boolean = true;
  #_showSidePanel: boolean = true;

  #onLayoutModeChange: ((mode: LayoutMode) => void) | null = null;
  #onPanelToggle: (() => void) | null = null;

  /** Rendered once: a reconnect keeps the DOM, state and listeners. */
  #rendered = false;

  connectedCallback(): void {
    if (this.#rendered) return;
    this.#rendered = true;
    this.id = 'layoutToolbar';
    this.innerHTML = LayoutToolbarElement.template;
    this.#initLayoutButtons();
    this.#initPanelToggles();
    this.#syncCachedFromDOM();
  }

  get layoutMode(): LayoutMode {
    return this.#_layoutMode;
  }

  get showCameraView(): boolean {
    return this.#_showCameraView;
  }

  get showVisualizer(): boolean {
    return this.#_showVisualizer;
  }

  get showMiniMap(): boolean {
    return this.#_showMiniMap;
  }

  /** Always true on a page whose panel cannot be hidden. */
  get showSidePanel(): boolean {
    return this.#_showSidePanel;
  }

  /**
   * A page with the docked layout: its side panel can be hidden, and a tab of
   * the panel shows the network, so the Brain switch goes away (the page calls
   * {@link setVisualizerShown} when that tab opens or closes).
   */
  useDockedLayout(): void {
    const sidePanel = this.querySelector<HTMLElement>('#showSidePanel');
    if (sidePanel) sidePanel.style.display = '';
    this.hideVisualizerSwitch();
  }

  /** For a page where this menu does not switch a network. */
  hideVisualizerSwitch(): void {
    const visualizer = this.querySelector<HTMLElement>('#showVisualizer');
    if (visualizer) visualizer.style.display = 'none';
  }

  /** For a page without a 3D view: the map is always the large view. */
  hideCameraView(): void {
    this.#_showCameraView = false;
    this.querySelector('#showCameraView')?.classList.remove('active');
    this.querySelectorAll<HTMLElement>(
      '[data-large-view], #showCameraView',
    ).forEach((el) => (el.style.display = 'none'));
  }

  /** Show or stop drawing the network. Does not call the toggle listener. */
  setVisualizerShown(on: boolean): void {
    this.#_showVisualizer = on;
    this.querySelector('#showVisualizer')?.classList.toggle('active', on);
  }

  /** Show or hide the mini-map. Does not call the toggle listener. */
  setMiniMapShown(on: boolean): void {
    this.#_showMiniMap = on;
    this.querySelector('#showMiniMap')?.classList.toggle('active', on);
  }

  /** Choose the large view, as the two buttons of the menu do. */
  setLayoutMode(mode: LayoutMode): void {
    this.setDefaultLayoutMode(mode);
    this.#onLayoutModeChange?.(mode);
  }

  setLayoutModeListener(listener: (mode: LayoutMode) => void): void {
    this.#onLayoutModeChange = listener;
  }

  setPanelToggleListener(listener: () => void): void {
    this.#onPanelToggle = listener;
  }

  #syncCachedFromDOM(): void {
    const cv = this.querySelector(
      '#showCameraView',
    ) as HTMLButtonElement | null;
    this.#_showCameraView = cv ? cv.classList.contains('active') : true;
    const vis = this.querySelector(
      '#showVisualizer',
    ) as HTMLButtonElement | null;
    this.#_showVisualizer = vis ? vis.classList.contains('active') : true;
    const mm = this.querySelector('#showMiniMap') as HTMLButtonElement | null;
    this.#_showMiniMap = mm ? mm.classList.contains('active') : true;
    const panel = this.querySelector('#showSidePanel');
    this.#_showSidePanel = panel ? panel.classList.contains('active') : true;
  }

  /** Update cached state from a button's classList. */
  #updateToggleCache(btn: HTMLButtonElement): void {
    switch (btn.id) {
      case 'showCameraView':
        this.#_showCameraView = btn.classList.contains('active');
        break;
      case 'showVisualizer':
        this.#_showVisualizer = btn.classList.contains('active');
        break;
      case 'showMiniMap':
        this.#_showMiniMap = btn.classList.contains('active');
        break;
      case 'showSidePanel':
        this.#_showSidePanel = btn.classList.contains('active');
        break;
    }
  }

  /**
   * Phone defaults: no network and no mini-map, which have no room beside the
   * large view and the small one.
   */
  applyMobileDefaults(): void {
    const visualizer = this.querySelector(
      '#showVisualizer',
    ) as HTMLButtonElement | null;
    if (visualizer) visualizer.classList.remove('active');
    const miniMap = this.querySelector(
      '#showMiniMap',
    ) as HTMLButtonElement | null;
    if (miniMap) miniMap.classList.remove('active');
    this.#syncCachedFromDOM();
  }

  setDefaultLayoutMode(mode: LayoutMode): void {
    this.#_layoutMode = mode;
    const layoutTopBig = this.querySelector(
      '#layoutTopBig',
    ) as HTMLButtonElement | null;
    const layoutCameraBig = this.querySelector(
      '#layoutCameraBig',
    ) as HTMLButtonElement | null;
    if (layoutTopBig)
      layoutTopBig.classList.toggle('active', mode === 'topview-big');
    if (layoutCameraBig)
      layoutCameraBig.classList.toggle('active', mode === 'camera-big');
  }

  #initLayoutButtons(): void {
    this.querySelector('#layoutTopBig')?.addEventListener('click', () =>
      this.setLayoutMode('topview-big'),
    );
    this.querySelector('#layoutCameraBig')?.addEventListener('click', () =>
      this.setLayoutMode('camera-big'),
    );
  }

  #initPanelToggles(): void {
    // Icon toggle buttons (3D / Network / Map) flip their `active` state the
    // same way the layout-mode buttons do.
    const toggleButtons =
      this.querySelectorAll<HTMLButtonElement>('.view-toggle-btn');
    toggleButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        btn.classList.toggle('active');
        this.#updateToggleCache(btn);
        if (this.#onPanelToggle) this.#onPanelToggle();
      });
    });

    // Remaining checkbox toggles (e.g. camera debug overlay).
    const checkboxes = this.querySelectorAll('input[type="checkbox"]');
    checkboxes.forEach((cb) => {
      cb.addEventListener('change', () => {
        if (this.#onPanelToggle) this.#onPanelToggle();
      });
    });
  }

  static readonly template = LAYOUT_TOOLBAR_TEMPLATE;
}

customElements.define('layout-toolbar', LayoutToolbarElement);
