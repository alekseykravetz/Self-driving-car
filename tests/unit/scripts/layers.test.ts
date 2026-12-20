import { describe, expect, it } from 'vitest';
import {
  ALLOWED_UPWARD,
  importViolation,
  layerOf,
} from '../../../scripts/layers.mjs';

describe('layer model (scripts/layers.mjs)', () => {
  it('classifies the DOM-free simulation services as layer 4', () => {
    expect(layerOf('simulation/types.ts')).toBe(4);
    expect(layerOf('simulation/spatialGridUtils.ts')).toBe(4);
    expect(layerOf('simulation/genetics/poolManager.ts')).toBe(4);
    expect(layerOf('store/storeManager.ts')).toBe(4);
  });

  it('classifies everything left under simulator/ as a page', () => {
    expect(layerOf('simulator/core/simulatorShell.ts')).toBe(6);
    expect(layerOf('simulator/training/trainingSimulator.ts')).toBe(6);
    expect(layerOf('landing/previewSimulatorEngine.ts')).toBe(6);
    expect(layerOf('landing/entry.ts')).toBe(6);
    expect(layerOf('gallery/entry.ts')).toBe(6);
    expect(layerOf('gallery/elementExhibits.ts')).toBe(6);
    expect(layerOf('world/page/worldEditorPage.ts')).toBe(6);
  });

  it('tolerates no upward import at all', () => {
    expect(ALLOWED_UPWARD.size).toBe(0);
  });

  it('rejects an upward import, type-only or not', () => {
    const up = [
      ['ui/molecules/previewSimulator.ts', 'landing/previewSimulatorEngine.ts'],
      ['simulation/genetics/poolManager.ts', 'ui/organisms/trainingPanel.ts'],
      ['car/car.ts', 'simulation/types.ts'],
      ['math/point.ts', 'car/car.ts'],
      ['viewport/worldView.ts', 'simulator/core/simulatorShell.ts'],
    ];
    for (const [from, to] of up) {
      expect(importViolation(from, to), `${from} -> ${to}`).toMatch(
        /^Layer violation/,
      );
      expect(importViolation(from, to, true)).toMatch(/^Layer violation/);
    }
  });

  it('allows a downward or same-layer import', () => {
    expect(
      importViolation(
        'simulator/core/simulatorShell.ts',
        'viewport/worldView.ts',
      ),
    ).toBeNull();
    expect(
      importViolation('landing/entry.ts', 'ui/molecules/previewSimulator.ts'),
    ).toBeNull();
    expect(
      importViolation('simulation/genetics/poolManager.ts', 'car/car.ts'),
    ).toBeNull();
    expect(importViolation('world/startInfo.ts', 'world/types.ts')).toBeNull();
  });

  it('keeps the by-design restrictions', () => {
    expect(importViolation('car/car.ts', 'neural-network/network.ts')).toMatch(
      /carBrainAdapter/,
    );
    expect(
      importViolation(
        'car/brain/carBrainAdapter.ts',
        'neural-network/network.ts',
      ),
    ).toBeNull();
  });

  it('only the race page may import the phone and webcam controls', () => {
    const sources = [
      'car/controls/cameraControls.ts',
      'car/controls/phoneControls.ts',
      'car/controls/markerDetector.ts',
    ];
    for (const to of sources) {
      for (const from of [
        'car/car.ts',
        'simulator/traffic/trafficSimulator.ts',
        'landing/entry.ts',
        'ui/organisms/worldSetup.ts',
      ]) {
        expect(importViolation(from, to), `${from} -> ${to}`).toMatch(
          /ControlSource/,
        );
        // A type-only import is refused too: Car must not even name them.
        expect(importViolation(from, to, true)).toMatch(/ControlSource/);
      }
      expect(importViolation('race/entry.ts', to)).toBeNull();
      expect(
        importViolation('simulator/racing/raceSimulator.ts', to),
      ).toBeNull();
    }
    expect(
      importViolation(
        'car/controls/cameraControls.ts',
        'car/controls/markerDetector.ts',
      ),
    ).toBeNull();
    // The interface itself is open to everyone.
    expect(
      importViolation('car/car.ts', 'car/controls/controlSource.ts'),
    ).toBeNull();
  });
});

describe('views do not load the training logic', () => {
  const panel = 'ui/organisms/trainingPanel.ts';
  const logic = [
    'simulation/genetics/trainingSession.ts',
    'simulation/genetics/poolManager.ts',
    'simulation/genetics/storageManager.ts',
  ];

  it('an organism must not value-import simulation/genetics', () => {
    for (const to of logic) {
      expect(importViolation(panel, to), to).toMatch(/is a view/);
      expect(importViolation('ui/organisms/poolTable.ts', to), to).toMatch(
        /is a view/,
      );
    }
  });

  it('an organism may name a type from it', () => {
    for (const to of logic) {
      expect(importViolation(panel, to, true), to).toBeNull();
    }
  });

  it('other services stay importable, and pages drive the session', () => {
    expect(importViolation(panel, 'simulation/types.ts')).toBeNull();
    expect(importViolation(panel, 'store/storeManager.ts')).toBeNull();
    expect(
      importViolation(
        'simulator/training/trainingSimulator.ts',
        'simulation/genetics/trainingSession.ts',
      ),
    ).toBeNull();
  });
});

describe('UI tiers', () => {
  const atom = 'ui/atoms/html.ts';
  const molecule = 'ui/molecules/carConfigForm.ts';
  const organism = 'ui/organisms/trainingPanel.ts';

  it('an atom imports only atoms', () => {
    expect(importViolation(atom, 'ui/atoms/iconRegistry.ts')).toBeNull();
    for (const to of [
      'ui/molecules/numInputRow.ts',
      'ui/organisms/trafficPanel.ts',
      'math/color.ts',
      'storage/localStore.ts',
      'car/config.ts',
    ]) {
      expect(importViolation(atom, to), to).toMatch(/is an atom/);
      expect(importViolation(atom, to, true), to).toMatch(/is an atom/);
    }
  });

  it('a molecule takes values from atoms, molecules and layers 0-2', () => {
    for (const to of [
      'ui/atoms/html.ts',
      'ui/molecules/numInputRow.ts',
      'math/worldUnits.ts',
      'input/types.ts',
      'car/config.ts',
      'neural-network/topology.ts',
      'world/types.ts',
    ]) {
      expect(importViolation(molecule, to), to).toBeNull();
    }
  });

  it('a molecule never loads storage, the store, services or a view', () => {
    for (const to of [
      'storage/localStore.ts',
      'store/storeManager.ts',
      'simulation/genetics/poolManager.ts',
      'simulation/types.ts',
      'viewport/viewport.ts',
    ]) {
      expect(importViolation(molecule, to), to).toMatch(/is a molecule/);
    }
  });

  it('a molecule may name a type from any lower layer', () => {
    for (const to of [
      'simulation/types.ts',
      'store/types.ts',
      'storage/localStore.ts',
      'viewport/viewport.ts',
    ]) {
      expect(importViolation(molecule, to, true), to).toBeNull();
    }
  });

  it('a molecule never imports an organism, even as a type', () => {
    expect(importViolation(molecule, organism)).toMatch(/organism/);
    expect(importViolation(molecule, organism, true)).toMatch(/organism/);
  });

  it('only the collapsible-toolbar helper may read storage', () => {
    expect(
      importViolation(
        'ui/molecules/collapsibleToolbar.ts',
        'storage/localStore.ts',
      ),
    ).toBeNull();
    expect(
      importViolation('ui/molecules/layoutToolbar.ts', 'storage/localStore.ts'),
    ).toMatch(/is a molecule/);
  });

  it('an organism imports anything the layer rule allows', () => {
    for (const to of [
      'store/storeManager.ts',
      'storage/localStore.ts',
      // A services module an organism may load. The training logic under
      // simulation/genetics is the one exception — see the suite above.
      'simulation/spatialGridUtils.ts',
      'ui/molecules/carConfigForm.ts',
      'ui/organisms/poolTable.ts',
      'viewport/viewport.ts',
    ]) {
      expect(importViolation(organism, to), to).toBeNull();
    }
    expect(
      importViolation(organism, 'simulator/core/simulatorShell.ts'),
    ).toMatch(/^Layer violation/);
  });
});
