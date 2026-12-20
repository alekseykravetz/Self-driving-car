// Page-wide atoms: <app-icon> is used in markup everywhere, and the tooltip
// installs one document-level listener. Every other module loads because
// something imports and USES it (see `requireElement` in ts/ui/atoms/dom.ts).
import '../ui/atoms/appIcon.js';
import '../ui/atoms/tooltip.js';
import { bootPage } from '../ui/atoms/bootPage.js';
import { requireById } from '../ui/atoms/dom.js';
import { StoreManager } from '../store/storeManager.js';
import { SimulatorPageHost } from '../simulator/views/simulatorPageHost.js';
import { RaceSimulator } from '../simulator/racing/raceSimulator.js';
import { CameraControls } from '../car/controls/cameraControls.js';
import { PhoneControls } from '../car/controls/phoneControls.js';
import type { ControlSource } from '../car/controls/controlSource.js';

void bootPage(async () => {
  // The manifest, the cars and the body of the selected world.
  await StoreManager.initWithActiveWorld();
  const host = new SimulatorPageHost();
  const { gameCanvas, networkCanvas, miniMapCanvas, cameraCanvas } = host;
  const ironManCanvas = requireById('ironManCanvas', HTMLCanvasElement);
  const statistics = requireById('statistics', HTMLElement);
  const params = new URLSearchParams(window.location.search);
  const mode = params.get('mode') || 'default';

  gameCanvas.width = window.innerWidth;
  cameraCanvas.width = window.innerWidth;
  document.body.style.flexDirection = 'column';

  const rightPanelWidth = 250;
  miniMapCanvas.width = rightPanelWidth;
  miniMapCanvas.height = rightPanelWidth;

  let controls: ControlSource | null = null;

  if (mode === 'camera') {
    gameCanvas.height = 0;
    cameraCanvas.height = window.innerHeight;
    ironManCanvas.style.display = '';
    controls = new CameraControls(ironManCanvas);
  } else if (mode === 'phone') {
    gameCanvas.height = 0;
    cameraCanvas.height = window.innerHeight;
    cameraCanvas.style.cssText =
      'top:50%;left:50%;position:absolute;transform:translate(-50%,-50%)';
    miniMapCanvas.style.display = 'none';
    statistics.style.display = 'none';
    host.toolbarPanel.style.display = 'none';
    controls = new PhoneControls(cameraCanvas);
    document.addEventListener('click', () => {
      document.body.requestFullscreen?.();
    });
  } else {
    gameCanvas.height = window.innerHeight / 2;
    cameraCanvas.height = window.innerHeight / 2;
  }

  statistics.style.width = `${rightPanelWidth}px`;
  statistics.style.height = `${window.innerHeight - 60 - rightPanelWidth}px`;

  // Build the selected world in time slices first, so a city-sized world
  // shows a progress bar instead of freezing the page.
  await host.prebuildActiveWorld();

  const sim = new RaceSimulator(
    gameCanvas,
    networkCanvas,
    miniMapCanvas,
    cameraCanvas,
    host,
    controls,
  );
  window.__sim = sim;
  if (params.has('paused')) {
    sim.pause();
  }
});
