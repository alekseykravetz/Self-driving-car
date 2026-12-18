import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Global + module mocks ─────────────────────────────────

const LS_STORE: Record<string, string> = {};

vi.stubGlobal('localStorage', {
  getItem: vi.fn((key: string) => LS_STORE[key] ?? null),
  setItem: vi.fn((key: string, value: string) => {
    LS_STORE[key] = value;
  }),
  removeItem: vi.fn((key: string) => {
    delete LS_STORE[key];
  }),
});

const store = vi.hoisted(() => ({
  instance: null as {
    setActiveWorldId: (id: string) => void;
    setEditorWorld: (world: object) => boolean;
  } | null,
  activeWorld: null as object | null,
}));

vi.mock('../../../../ts/store/storeManager.js', () => ({
  StoreManager: {
    getInstance: () => store.instance,
    getActiveWorld: () => store.activeWorld,
  },
}));

import { StoreWorldEditorPersistence } from '../../../../ts/world/page/storeWorldEditorPersistence.js';
import { DEFAULT_LAYER_VISIBILITY } from '../../../../ts/world/types.js';

beforeEach(() => {
  for (const k in LS_STORE) delete LS_STORE[k];
  store.instance = {
    setActiveWorldId: vi.fn(),
    setEditorWorld: vi.fn(() => true),
  };
  store.activeWorld = null;
  vi.clearAllMocks();
});

describe('StoreWorldEditorPersistence', () => {
  describe('getEditorWorld', () => {
    it('parses the world stored under the editorWorld key', () => {
      LS_STORE['editorWorld'] = JSON.stringify({ version: 3, zoom: 2 });

      expect(new StoreWorldEditorPersistence().getEditorWorld()).toEqual({
        version: 3,
        zoom: 2,
      });
      expect(localStorage.getItem).toHaveBeenCalledWith('editorWorld');
    });

    it('returns null when nothing is stored', () => {
      expect(new StoreWorldEditorPersistence().getEditorWorld()).toBeNull();
    });

    it('returns null for malformed JSON instead of throwing', () => {
      LS_STORE['editorWorld'] = '{not json';

      expect(new StoreWorldEditorPersistence().getEditorWorld()).toBeNull();
    });
  });

  describe('store delegation', () => {
    it('getActiveWorld returns the store active world', () => {
      const world = { version: 3 };
      store.activeWorld = world;

      expect(new StoreWorldEditorPersistence().getActiveWorld()).toBe(world);
    });

    it('selectEditorWorld activates the "editor" world id', () => {
      new StoreWorldEditorPersistence().selectEditorWorld();

      expect(store.instance!.setActiveWorldId).toHaveBeenCalledWith('editor');
    });

    it('setEditorWorld forwards the world and returns the store result', () => {
      const world = { version: 3 };
      const persistence = new StoreWorldEditorPersistence();

      expect(persistence.setEditorWorld(world)).toBe(true);
      expect(store.instance!.setEditorWorld).toHaveBeenCalledWith(world);

      store.instance!.setEditorWorld = vi.fn(() => false);
      expect(persistence.setEditorWorld(world)).toBe(false);
    });

    it('tolerates an uninitialized store', () => {
      store.instance = null;
      const persistence = new StoreWorldEditorPersistence();

      expect(() => persistence.selectEditorWorld()).not.toThrow();
      expect(persistence.setEditorWorld({})).toBe(false);
    });
  });

  describe('layer visibility', () => {
    it('round-trips through the editor:worldLayers key as JSON', () => {
      const persistence = new StoreWorldEditorPersistence();
      const visibility = { ...DEFAULT_LAYER_VISIBILITY, trees: false };

      persistence.saveLayerVisibility(visibility);

      expect(LS_STORE['editor:worldLayers']).toBe(JSON.stringify(visibility));
      expect(persistence.loadLayerVisibility()).toEqual(visibility);
    });

    it('returns a partial stored preference unmerged', () => {
      LS_STORE['editor:worldLayers'] = JSON.stringify({ buildings: false });

      expect(new StoreWorldEditorPersistence().loadLayerVisibility()).toEqual({
        buildings: false,
      });
    });

    it('returns null when missing or malformed', () => {
      const persistence = new StoreWorldEditorPersistence();
      expect(persistence.loadLayerVisibility()).toBeNull();

      LS_STORE['editor:worldLayers'] = 'oops';
      expect(persistence.loadLayerVisibility()).toBeNull();
    });
  });
});
