import { StoreManager } from '../../store/storeManager.js';
import { LS_KEYS, readJson, writeJson } from '../../storage/localStore.js';
import type { WorldEditorPersistence, WorldLayerVisibility } from '../types.js';

/**
 * Production {@link WorldEditorPersistence}: the editor's only direct
 * integration with `localStorage` and the {@link StoreManager}.
 */
export class StoreWorldEditorPersistence implements WorldEditorPersistence {
  getEditorWorld(): object | null {
    return readJson<object>(LS_KEYS.editorWorld);
  }

  getActiveWorld(): object | null {
    return StoreManager.getActiveWorld();
  }

  selectEditorWorld(): void {
    StoreManager.getInstance()?.setActiveWorldId('editor');
  }

  setEditorWorld(world: object): boolean {
    return StoreManager.getInstance()?.setEditorWorld(world) ?? false;
  }

  loadLayerVisibility(): Partial<WorldLayerVisibility> | null {
    return readJson<Partial<WorldLayerVisibility>>(LS_KEYS.editorWorldLayers);
  }

  saveLayerVisibility(visibility: WorldLayerVisibility): void {
    writeJson(LS_KEYS.editorWorldLayers, visibility);
  }
}
