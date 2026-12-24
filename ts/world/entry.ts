// Page-wide atoms: <app-icon> is used in markup everywhere, and the tooltip
// installs one document-level listener. Every other module loads because
// something imports and USES it (see `requireElement` in ts/ui/atoms/dom.ts).
import '../ui/atoms/appIcon.js';
import '../ui/atoms/tooltip.js';
import { bootPage } from '../ui/atoms/bootPage.js';
import { requireById, requireElement } from '../ui/atoms/dom.js';
import { WorldEditorPanelElement } from '../ui/organisms/worldEditorPanel.js';
import { StoreManager } from '../store/storeManager.js';
import { EDITOR_MINI_MAP_SIZE, WorldEditor } from './page/worldEditorPage.js';

void bootPage(async () => {
  // The manifest, the cars and the body of the selected world.
  await StoreManager.initWithActiveWorld();
  const myCanvas = requireById('myCanvas', HTMLCanvasElement);
  const miniMapCanvas = requireById('miniMapCanvas', HTMLCanvasElement);
  const panel = requireElement('world-editor-panel', WorldEditorPanelElement);
  // The map has the room beside the panel; on a phone the panel lies over it.
  const phone = window.matchMedia('(max-width: 768px)');
  function resizeCanvas(): void {
    const panelWidth = phone.matches ? 0 : panel.getBoundingClientRect().width;
    myCanvas.width = Math.max(0, Math.floor(window.innerWidth - panelWidth));
    myCanvas.height = window.innerHeight;
  }

  resizeCanvas();

  miniMapCanvas.width = EDITOR_MINI_MAP_SIZE;
  miniMapCanvas.height = EDITOR_MINI_MAP_SIZE;

  const worldEditor = new WorldEditor(myCanvas, miniMapCanvas);

  // Resizing clears the canvas buffer, so repaint once. Do NOT call animate()
  // here: the running loop repaints on its own, and a paused editor must stay
  // paused.
  window.addEventListener('resize', () => {
    resizeCanvas();
    worldEditor.draw();
  });

  worldEditor.animate();
  window.__sim = worldEditor;
  const params = new URLSearchParams(window.location.search);
  // Deep-link from the landing page: start with a fresh graph and open the OSM
  // import panel immediately (?import=osm).
  if (params.get('import') === 'osm') {
    worldEditor.dispose();
    worldEditor.openOsmPanel();
  }
  if (params.has('paused')) {
    worldEditor.pause?.();
  }
});
