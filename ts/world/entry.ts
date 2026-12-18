import '../ui/atoms/appIcon.js';
import '../ui/atoms/tooltip.js';
import { StoreManager } from '../store/storeManager.js';
import { WorldEditor } from './page/worldEditorPage.js';

declare const myCanvas: HTMLCanvasElement;
declare const miniMapCanvas: HTMLCanvasElement;

import '../math/primitives/point.js';
import '../math/primitives/segment.js';
import '../math/primitives/polygon.js';
import '../math/primitives/envelope.js';
import '../math/utils.js';
import '../math/graph/graph.js';
import '../math/osm-importer/osm.js';
import '../rendering/pointRenderer.js';
import '../rendering/segmentRenderer.js';
import '../rendering/polygonRenderer.js';
import '../rendering/envelopeRenderer.js';
import '../world/types.js';
import '../world/corridor.js';
import '../world/generation/worldGenerator.js';
import '../world/items/tree.js';
import '../world/items/building.js';
import '../world/markings/marking.js';
import '../world/markings/stop.js';
import '../world/markings/start.js';
import '../world/markings/crossing.js';
import '../world/markings/parking.js';
import '../world/markings/light.js';
import '../world/markings/target.js';
import '../world/markings/yield.js';
import '../world/editors/markingEditor.js';
import '../world/editors/graphEditor.js';
import '../world/editors/stopEditor.js';
import '../world/editors/startEditor.js';
import '../world/editors/crossingEditor.js';
import '../world/editors/parkingEditor.js';
import '../world/editors/lightEditor.js';
import '../world/editors/targetEditor.js';
import '../world/editors/yieldEditor.js';
import '../world/editors/corridorEditor.js';
import '../world/trafficManager.js';
import '../world/world.js';
import '../world/loader/worldLoader.js';
import '../viewport/scaleIndicator.js';
import '../viewport/viewport.js';
import '../mini-map/miniMap.js';
import '../car/loader/carLoader.js';
import '../store/types.js';
import '../store/storeManager.js';
import '../ui/molecules/worldSetupTemplate.js';
import '../ui/molecules/shortcutsToolbarTemplate.js';
import '../ui/molecules/worldLayersToolbarTemplate.js';
import '../ui/molecules/modeControls.js';
import '../ui/molecules/assetSelectors.js';
import '../ui/molecules/worldSetup.js';
import '../ui/molecules/shortcutsToolbar.js';
import '../ui/molecules/worldLayersToolbar.js';
import '../ui/molecules/editorToolbar.js';
import '../ui/organisms/worldEditorPanelTemplate.js';
import '../ui/organisms/worldEditorPanel.js';
import '../ui/molecules/generationProgress.js';

(async () => {
  await StoreManager.init();
  function resizeCanvas() {
    myCanvas.width = window.innerWidth;
    myCanvas.height = window.innerHeight;
  }

  resizeCanvas();

  miniMapCanvas.width = 220;
  miniMapCanvas.height = 220;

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
})();
