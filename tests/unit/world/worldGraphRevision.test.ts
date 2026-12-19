import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Point } from '../../../ts/math/primitives/point.js';
import { Segment } from '../../../ts/math/primitives/segment.js';
import { Graph } from '../../../ts/math/graph/graph.js';
import { World } from '../../../ts/world/world.js';
import { Light } from '../../../ts/world/markings/light.js';
import * as oneWayArrows from '../../../ts/world/oneWayArrows.js';
import * as roadSignage from '../../../ts/world/roadSignage.js';
import * as roadTiers from '../../../ts/world/roadTiers.js';
import { setupImageMock } from '../../helpers/setupImageMock.js';
import { mockCanvas2D } from '../../helpers/mockCanvas2D.js';

/** A named, one-way crossroad, so every graph-derived cache has work to do. */
function makeWorld(): World {
  const center = new Point(0, 0);
  const arms = [
    new Point(0, 600),
    new Point(0, -600),
    new Point(600, 0),
    new Point(-600, 0),
  ];
  const segments = arms.map(
    (arm) =>
      new Segment(center, arm, true, false, {
        name: 'Main',
        maxSpeed: 50,
        ref: '4',
        highwayType: 'primary',
      }),
  );
  const world = new World(new Graph([center, ...arms], segments));
  world.zoom = 1;
  world.generate({ buildings: false, trees: false });
  return world;
}

describe('World graph revision', () => {
  const options = { viewPoint: new Point(0, 0) };

  beforeAll(() => {
    setupImageMock();
  });

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('draws without ever hashing the graph', () => {
    const world = makeWorld();
    const { ctx } = mockCanvas2D();
    const hash = vi.spyOn(world.graph, 'hash');

    for (let i = 0; i < 5; i++) world.draw(ctx, options);

    expect(hash).not.toHaveBeenCalled();
  });

  it('computes each graph-derived cache once for any number of draws', () => {
    const world = makeWorld();
    const { ctx } = mockCanvas2D();
    const arrows = vi.spyOn(oneWayArrows, 'computeOneWayArrowPlacements');
    const speedSigns = vi.spyOn(roadSignage, 'computeSpeedSignPlacements');
    const shields = vi.spyOn(roadSignage, 'computeRoadShieldPlacements');
    const tiers = vi.spyOn(roadTiers, 'sortEnvelopesByTier');

    for (let i = 0; i < 5; i++) world.draw(ctx, options);

    expect(arrows).toHaveBeenCalledTimes(1);
    expect(speedSigns).toHaveBeenCalledTimes(1);
    expect(shields).toHaveBeenCalledTimes(1);
    expect(tiers).toHaveBeenCalledTimes(1);
  });

  it('markGraphChanged() bumps the revision and invalidates the caches', () => {
    const world = makeWorld();
    const { ctx } = mockCanvas2D();
    const arrows = vi.spyOn(oneWayArrows, 'computeOneWayArrowPlacements');
    const tiers = vi.spyOn(roadTiers, 'sortEnvelopesByTier');
    world.draw(ctx, options);
    const before = world.graphRevision;

    world.graph.segments[0].highwayType = 'residential';
    world.markGraphChanged();
    world.draw(ctx, options);
    world.draw(ctx, options);

    expect(world.graphRevision).toBe(before + 1);
    expect(arrows).toHaveBeenCalledTimes(2);
    expect(tiers).toHaveBeenCalledTimes(2);
  });

  it('rebuilds the traffic control centers on a new revision', () => {
    const world = makeWorld();
    const { ctx } = mockCanvas2D();
    world.markings.push(new Light(new Point(0, 60), new Point(0, -1), 50));
    world.draw(ctx, options);
    const built = world.trafficManager.controlCenters;
    expect(built).toHaveLength(1);

    world.draw(ctx, options);
    expect(world.trafficManager.controlCenters).toBe(built);

    world.markGraphChanged();
    world.draw(ctx, options);
    expect(world.trafficManager.controlCenters).not.toBe(built);
  });

  describe('syncGraphRevision() — the world editor’s change detector', () => {
    it('returns the graph hash', () => {
      const world = makeWorld();

      expect(world.syncGraphRevision()).toBe(world.graph.hash());
    });

    it('bumps the revision only when the hash changed since the last call', () => {
      const world = makeWorld();

      world.syncGraphRevision();
      const first = world.graphRevision;
      world.syncGraphRevision();
      world.syncGraphRevision();
      expect(world.graphRevision).toBe(first);

      // An edit nobody announced: a moved point.
      world.graph.points[1].y = 700;
      world.syncGraphRevision();
      expect(world.graphRevision).toBe(first + 1);

      // A metadata edit (inspect mode).
      world.graph.segments[0].name = 'Side';
      world.syncGraphRevision();
      expect(world.graphRevision).toBe(first + 2);
    });

    it('lets a draw pick up an unannounced edit, as the editor relies on', () => {
      const world = makeWorld();
      const { ctx } = mockCanvas2D();
      const arrows = vi.spyOn(oneWayArrows, 'computeOneWayArrowPlacements');
      world.syncGraphRevision();
      world.draw(ctx, options);
      expect(arrows).toHaveBeenCalledTimes(1);

      world.graph.points[1].y = 700;
      world.syncGraphRevision();
      world.draw(ctx, options);

      expect(arrows).toHaveBeenCalledTimes(2);
    });
  });

  it('a loaded world starts its traffic manager on its own revision', () => {
    const world = makeWorld();
    world.markings.push(new Light(new Point(0, 60), new Point(0, -1), 50));
    const loaded = World.load(JSON.parse(JSON.stringify(world)));
    const { ctx } = mockCanvas2D();
    const built = loaded.trafficManager.controlCenters;
    expect(built).toHaveLength(1);

    // The first draw must find the control centers already current.
    loaded.draw(ctx, options);
    expect(loaded.trafficManager.controlCenters).toBe(built);
  });
});
