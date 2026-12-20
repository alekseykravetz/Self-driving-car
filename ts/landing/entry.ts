// Page-wide atoms: <app-icon> is used in markup everywhere, and the tooltip
// installs one document-level listener.
import '../ui/atoms/appIcon.js';
import '../ui/atoms/tooltip.js';
// <store-panel> is declared in index.html and drives itself; no code here
// calls it, so this import is what registers it.
import '../ui/organisms/storePanel.js';
import { bootPage } from '../ui/atoms/bootPage.js';
import { optionalElement } from '../ui/atoms/dom.js';
import { PreviewSimulatorElement } from '../ui/molecules/previewSimulator.js';
import { initLandingPreview } from './landingPreview.js';
import { PreviewSimulatorEngine } from './previewSimulatorEngine.js';

void bootPage(() => {
  // The element is a canvas shell; this page supplies the simulation it shows.
  optionalElement(
    'preview-simulator',
    PreviewSimulatorElement,
  )?.setEngineFactory(
    (canvas) =>
      new PreviewSimulatorEngine({
        canvas,
        paused: new URLSearchParams(window.location.search).has('paused'),
      }),
  );
  initLandingPreview();
});
