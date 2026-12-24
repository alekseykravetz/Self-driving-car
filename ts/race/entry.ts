// Page-wide atoms: <app-icon> is used in markup everywhere, and the tooltip
// installs one document-level listener. Every other module loads because
// something imports and USES it (see `requireElement` in ts/ui/atoms/dom.ts).
import '../ui/atoms/appIcon.js';
import '../ui/atoms/tooltip.js';
import { bootPage } from '../ui/atoms/bootPage.js';
import { requireById } from '../ui/atoms/dom.js';
import { StoreManager } from '../store/storeManager.js';
import { SimulatorPageHost } from '../simulator/views/simulatorPageHost.js';
import { RACE_MINI_MAP_SIZE } from '../simulator/rendering/layoutManager.js';
import { RaceSimulator } from '../simulator/racing/raceSimulator.js';
import { CameraControls } from '../car/controls/cameraControls.js';
import { PhoneControls } from '../car/controls/phoneControls.js';
import type { ControlSource } from '../car/controls/controlSource.js';

void bootPage(async () => {
  // The manifest, the cars and the body of the selected world.
  await StoreManager.initWithActiveWorld();
  const params = new URLSearchParams(window.location.search);
  const mode = params.get('mode') || 'default';
  // Phone tilt shows the 3D view alone, with nothing at the bottom.
  if (mode === 'phone') document.querySelector('phone-nav')?.remove();
  const host = new SimulatorPageHost();
  const { gameCanvas, networkCanvas, miniMapCanvas, cameraCanvas } = host;
  const ironManCanvas = requireById('ironManCanvas', HTMLCanvasElement);
  const statistics = requireById('statistics', HTMLElement);

  miniMapCanvas.width = RACE_MINI_MAP_SIZE;
  miniMapCanvas.height = RACE_MINI_MAP_SIZE;

  let controls: ControlSource | null = null;

  // Phone and camera mode: 3D over the whole window and no map, sized once.
  // The default mode has a layout, which `RaceSimulator` applies.
  if (mode === 'camera' || mode === 'phone') {
    gameCanvas.width = window.innerWidth;
    gameCanvas.height = 0;
    cameraCanvas.width = window.innerWidth;
    cameraCanvas.height = window.innerHeight;
    document.body.style.flexDirection = 'column';
    statistics.style.width = `${RACE_MINI_MAP_SIZE}px`;
    statistics.style.height = `${window.innerHeight - 60 - RACE_MINI_MAP_SIZE}px`;
  }

  if (mode === 'camera') {
    ironManCanvas.style.display = '';
    controls = new CameraControls(ironManCanvas);
  } else if (mode === 'phone') {
    cameraCanvas.style.cssText =
      'top:50%;left:50%;position:absolute;transform:translate(-50%,-50%)';
    miniMapCanvas.style.display = 'none';
    statistics.style.display = 'none';
    host.toolbarPanel.style.display = 'none';
    controls = new PhoneControls(cameraCanvas);
    document.addEventListener('click', () => {
      document.body.requestFullscreen?.();
    });
  }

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
