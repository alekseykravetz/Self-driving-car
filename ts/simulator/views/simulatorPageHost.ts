import { WorldSetupElement } from '../../ui/molecules/worldSetup.js';
import { LayoutToolbarElement } from '../../ui/molecules/layoutToolbar.js';
import { AnimationLoopToolbarElement } from '../../ui/molecules/animationLoopToolbar.js';
import { WorldLayersToolbarElement } from '../../ui/molecules/worldLayersToolbar.js';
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
  }
}
