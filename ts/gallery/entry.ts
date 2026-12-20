// Page-wide atoms: <app-icon> is used in markup everywhere, and the tooltip
// installs one document-level listener.
import '../ui/atoms/appIcon.js';
import '../ui/atoms/tooltip.js';
import { bootPage } from '../ui/atoms/bootPage.js';
import { requireById } from '../ui/atoms/dom.js';
import { EXHIBITS } from './exhibits.js';
import { GalleryPage } from './galleryPage.js';

void bootPage(() => {
  new GalleryPage(
    {
      nav: requireById('galleryNav', HTMLElement),
      title: requireById('galleryTitle', HTMLElement),
      note: requireById('galleryNote', HTMLElement),
      stage: requireById('galleryStage', HTMLElement),
    },
    EXHIBITS,
  ).start();
});
