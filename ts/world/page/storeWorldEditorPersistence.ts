import { StoreManager } from '../../store/storeManager.js';
import { safeJsonParse } from '../../math/serialization.js';
import type { WorldEditorPersistence, WorldLayerVisibility } from '../types.js';

/** localStorage key holding the world last saved by the editor. */
const EDITOR_WORLD_KEY = 'editorWorld';
/** localStorage key for the editor's per-layer visibility preference. */
const EDITOR_LAYERS_KEY = 'editor:worldLayers';

/**
 * Production {@link WorldEditorPersistence}: the editor's only direct
 * integration with `localStorage` and the {@link StoreManager}.
 */
export class StoreWorldEditorPersistence implements WorldEditorPersistence {
  getEditorWorld(): object | null {
    return safeJsonParse<object>(localStorage.getItem(EDITOR_WORLD_KEY));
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
    return safeJsonParse<Partial<WorldLayerVisibility>>(
      localStorage.getItem(EDITOR_LAYERS_KEY),
    );
  }

  saveLayerVisibility(visibility: WorldLayerVisibility): void {
    localStorage.setItem(EDITOR_LAYERS_KEY, JSON.stringify(visibility));
  }
}
