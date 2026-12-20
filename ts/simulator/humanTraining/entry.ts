// Page-wide atoms: <app-icon> is used in markup everywhere, and the tooltip
// installs one document-level listener. Every other module loads because
// something imports and USES it (see `requireElement` in ts/ui/atoms/dom.ts).
import '../../ui/atoms/appIcon.js';
import '../../ui/atoms/tooltip.js';
import { bootPage } from '../../ui/atoms/bootPage.js';
import { StoreManager } from '../../store/storeManager.js';
import { SimulatorPageHost } from '../views/simulatorPageHost.js';
import { HumanBackpropSimulator } from './humanBackpropSimulator.js';

void bootPage(async () => {
  // The manifest, the cars and the body of the selected world.
  await StoreManager.initWithActiveWorld();
  const host = new SimulatorPageHost();
  // World mode opens the selected world: build it in time slices first, so a
  // city-sized world shows a progress bar instead of freezing the page.
  if (new URLSearchParams(window.location.search).get('mode') !== 'simple') {
    await host.prebuildActiveWorld();
  }
  const sim = new HumanBackpropSimulator(
    host.gameCanvas,
    host.networkCanvas,
    host.miniMapCanvas,
    host.cameraCanvas,
    host,
  );
  window.__sim = sim;
  if (new URLSearchParams(window.location.search).has('paused')) {
    sim.pause();
  }
});
