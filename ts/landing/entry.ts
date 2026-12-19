// Page-wide atoms: <app-icon> is used in markup everywhere, and the tooltip
// installs one document-level listener.
import '../ui/atoms/appIcon.js';
import '../ui/atoms/tooltip.js';
// <store-panel> is declared in index.html and drives itself; no code here
// calls it, so this import is what registers it. (<preview-simulator> loads
// through landingPreview.ts, which uses it.)
import '../ui/organisms/storePanel.js';
import { bootPage } from '../ui/atoms/bootPage.js';
import { initLandingPreview } from './landingPreview.js';

void bootPage(() => {
  initLandingPreview();
});
