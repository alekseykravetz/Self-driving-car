import { WorldSetupElement } from '../../ui/organisms/worldSetup.js';
import { LayoutToolbarElement } from '../../ui/molecules/layoutToolbar.js';
import { AnimationLoopToolbarElement } from '../../ui/molecules/animationLoopToolbar.js';
import { WorldLayersToolbarElement } from '../../ui/molecules/worldLayersToolbar.js';
import { GenerationProgressElement } from '../../ui/molecules/generationProgress.js';
import { PhoneNavElement } from '../../ui/molecules/phoneNav.js';
import { StoreManager } from '../../store/storeManager.js';
import { prebuildWorld } from '../../world/loader/loadWorld.js';
import {
  optionalElement,
  requireById,
  requireElement,
} from '../../ui/atoms/dom.js';

/**
 * SimulatorPageHost — the checked contract between a simulator page's HTML
 * and the shell: the four canvases and the shared toolbar elements every
 * simulator page declares.
 *
 * It is created once per page and injected into the shell constructor, so the
 * shell never reaches into the global document. Every lookup is checked
 * (`requireElement` / `requireById`): a page whose HTML lacks an element, or
 * whose element is not registered, fails here with a message naming it. The
 * element classes are VALUE imports, so the modules that register them load
 * because this file uses them — the page entry needs no side-effect imports.
 */

/**
 * A world that builds faster than this never shows the progress overlay: a
 * small world is ready in a few milliseconds and the overlay would only flash.
 */
export const WORLD_OVERLAY_DELAY_MS = 150;

export class SimulatorPageHost {
  readonly gameCanvas: HTMLCanvasElement;
  readonly networkCanvas: HTMLCanvasElement;
  readonly miniMapCanvas: HTMLCanvasElement;
  readonly cameraCanvas: HTMLCanvasElement;
  readonly toolbarPanel: WorldSetupElement;
  readonly layoutToolbar: LayoutToolbarElement;
  /** Absent on a page with no pause / render-interval controls (race). */
  readonly animationLoopToolbar: AnimationLoopToolbarElement | null;
  /** Absent on a page with no per-layer visibility controls. */
  readonly worldLayersToolbar: WorldLayersToolbarElement | null;
  /** The "Loading world…" overlay; absent on a page that does not declare it. */
  readonly generationProgress: GenerationProgressElement | null;
  /** Absent on a page without a phone layout (the race with phone tilt). */
  readonly phoneNav: PhoneNavElement | null;

  constructor() {
    this.gameCanvas = requireById('gameCanvas', HTMLCanvasElement);
    this.networkCanvas = requireById('networkCanvas', HTMLCanvasElement);
    this.miniMapCanvas = requireById('miniMapCanvas', HTMLCanvasElement);
    this.cameraCanvas = requireById('cameraCanvas', HTMLCanvasElement);
    this.toolbarPanel = requireElement('world-setup', WorldSetupElement);
    this.layoutToolbar = requireElement('layout-toolbar', LayoutToolbarElement);
    this.animationLoopToolbar = optionalElement(
      'animation-loop-toolbar',
      AnimationLoopToolbarElement,
    );
    this.worldLayersToolbar = optionalElement(
      'world-layers-toolbar',
      WorldLayersToolbarElement,
    );
    this.phoneNav = optionalElement('phone-nav', PhoneNavElement);
    this.generationProgress = optionalElement(
      'generation-progress',
      GenerationProgressElement,
    );
  }

  /**
   * Build the world for `raw` in time slices — behind the progress overlay
   * once it takes longer than `WORLD_OVERLAY_DELAY_MS` — so that the
   * simulator's own synchronous `loadWorldOrEmpty(raw)` returns at once
   * instead of freezing the page while a city-sized world is rebuilt. Safe
   * with any `raw`: a missing or bad world is left for that load to report.
   */
  async prebuildWorld(raw: unknown): Promise<void> {
    const overlay = this.generationProgress;
    let shown = false;
    const timer = setTimeout(() => {
      shown = true;
      overlay?.start('Loading world…');
    }, WORLD_OVERLAY_DELAY_MS);
    try {
      await prebuildWorld(raw, (fraction) => {
        if (shown) {
          overlay?.update({
            stage: 'roads',
            label: 'Building roads…',
            fraction,
          });
        }
      });
    } finally {
      clearTimeout(timer);
      if (shown) overlay?.finish();
    }
  }

  /** {@link prebuildWorld} for the world a simulator opens at start-up. */
  async prebuildActiveWorld(): Promise<void> {
    await this.prebuildWorld(
      StoreManager.getActiveWorld() ?? StoreManager.getEditorWorld(),
    );
  }
}
