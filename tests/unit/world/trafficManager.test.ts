import { describe, it, expect, vi } from 'vitest';
import { Point } from '../../../ts/math/primitives/point.js';
import { Segment } from '../../../ts/math/primitives/segment.js';
import { Graph } from '../../../ts/math/graph/graph.js';
import { TrafficManager } from '../../../ts/world/trafficManager.js';
import { Light } from '../../../ts/world/markings/light.js';
import { SIMULATION_FPS } from '../../../ts/math/worldUnits.js';

function makeCrossroadGraph(): Graph {
  const center = new Point(0, 0);
  const north = new Point(0, 100);
  const south = new Point(0, -100);
  const east = new Point(100, 0);
  const graph = new Graph();
  [center, north, south, east].forEach((p) => graph.tryAddPoint(p));
  graph.tryAddSegment(new Segment(center, north));
  graph.tryAddSegment(new Segment(center, south));
  graph.tryAddSegment(new Segment(center, east));
  return graph;
}

function makeLightAtCrossroad(): Light {
  return new Light(new Point(0, 0), new Point(1, 0), 50);
}

describe('TrafficManager', () => {
  it('constructor with empty markings creates no control centers', () => {
    const graph = makeCrossroadGraph();
    const manager = new TrafficManager(graph, []);
    expect(manager.controlCenters).toHaveLength(0);
    expect(manager.frameCount).toBe(0);
  });

  it('detects crossroads and creates control centers', () => {
    const graph = makeCrossroadGraph();
    const light = makeLightAtCrossroad();
    const manager = new TrafficManager(graph, [light]);
    expect(manager.controlCenters.length).toBeGreaterThanOrEqual(1);
    expect(manager.controlCenters[0].lights.length).toBe(1);
  });

  it('initializeControlCenters groups lights to nearest crossroad', () => {
    const graph = makeCrossroadGraph();
    const light1 = new Light(new Point(0, 0), new Point(1, 0), 50);
    const light2 = new Light(new Point(50, 0), new Point(1, 0), 50);
    const manager = new TrafficManager(graph, [light1, light2]);
    expect(manager.controlCenters.length).toBe(1);
    expect(manager.controlCenters[0].lights).toHaveLength(2);
  });

  it('step() cycles light through green→yellow at expected ticks', () => {
    const graph = makeCrossroadGraph();
    const light = makeLightAtCrossroad();
    const manager = new TrafficManager(graph, [light]);

    manager.frameCount = 0;
    manager.step();
    expect(light.state).toBe('green');

    manager.frameCount = 60;
    manager.step();
    expect(light.state).toBe('green');

    manager.frameCount = 119;
    manager.step();
    expect(light.state).toBe('green');

    manager.frameCount = 120;
    manager.step();
    expect(light.state).toBe('yellow');

    manager.frameCount = 179;
    manager.step();
    expect(light.state).toBe('yellow');

    manager.frameCount = 180;
    manager.step();
    expect(light.state).toBe('green');
  });

  it('one light-cycle tick lasts SIMULATION_FPS steps', () => {
    const graph = makeCrossroadGraph();
    const light = makeLightAtCrossroad();
    const manager = new TrafficManager(graph, [light]);

    // Green lasts 2 ticks: the first 2 × SIMULATION_FPS steps.
    for (let i = 0; i < 2 * SIMULATION_FPS; i++) {
      manager.step();
      expect(light.state).toBe('green');
    }
    // Yellow lasts 1 tick: the next SIMULATION_FPS steps.
    for (let i = 0; i < SIMULATION_FPS; i++) {
      manager.step();
      expect(light.state).toBe('yellow');
    }
    manager.step();
    expect(light.state).toBe('green');
  });

  it('step() skips overridden lights', () => {
    const graph = makeCrossroadGraph();
    const light = makeLightAtCrossroad();
    const manager = new TrafficManager(graph, [light]);

    light.override('red');
    manager.frameCount = 120;
    manager.step();
    expect(light.state).toBe('red');
    expect(light.overridden).toBe(true);
  });

  it('step() leaves an overridden light alone but keeps cycling the others', () => {
    const graph = makeCrossroadGraph();
    const light1 = makeLightAtCrossroad();
    const light2 = new Light(new Point(50, 0), new Point(1, 0), 50);
    const manager = new TrafficManager(graph, [light1, light2]);

    manager.overrideLight(light1, 'off');
    for (let i = 0; i < 400; i++) {
      manager.step();
      expect(light1.state).toBe('off');
    }
    // The clock kept running underneath the override, so the other light
    // moved through its phases.
    expect(manager.frameCount).toBe(400);
    expect(light2.state).not.toBe('off');
  });

  it('overrideLight() sets overridden flag and state', () => {
    const graph = makeCrossroadGraph();
    const light = makeLightAtCrossroad();
    const manager = new TrafficManager(graph, [light]);

    manager.overrideLight(light, 'green');
    expect(light.state).toBe('green');
    expect(light.overridden).toBe(true);
  });

  it('releaseOverride() clears overridden flag', () => {
    const graph = makeCrossroadGraph();
    const light = makeLightAtCrossroad();
    const manager = new TrafficManager(graph, [light]);

    manager.overrideLight(light, 'green');
    expect(light.overridden).toBe(true);

    manager.releaseOverride(light);
    expect(light.overridden).toBe(false);
  });

  it('releaseAllOverrides() releases all overridden lights', () => {
    const graph = makeCrossroadGraph();
    const light1 = makeLightAtCrossroad();
    const light2 = new Light(new Point(50, 0), new Point(1, 0), 50);
    const manager = new TrafficManager(graph, [light1, light2]);

    manager.overrideLight(light1, 'green');
    manager.overrideLight(light2, 'red');
    expect(light1.overridden).toBe(true);
    expect(light2.overridden).toBe(true);

    manager.releaseAllOverrides();
    expect(light1.overridden).toBe(false);
    expect(light2.overridden).toBe(false);
  });

  it('each step() advances frameCount by exactly one', () => {
    const graph = makeCrossroadGraph();
    const light = makeLightAtCrossroad();
    const manager = new TrafficManager(graph, [light]);
    expect(manager.frameCount).toBe(0);

    manager.step();
    expect(manager.frameCount).toBe(1);

    manager.step();
    expect(manager.frameCount).toBe(2);

    for (let i = 0; i < 25; i++) manager.step();
    expect(manager.frameCount).toBe(27);
  });

  it('step() advances the clock even when there are no lights', () => {
    const manager = new TrafficManager(makeCrossroadGraph(), []);
    for (let i = 0; i < 5; i++) manager.step();
    expect(manager.frameCount).toBe(5);
  });

  it('step() never computes the graph hash', () => {
    const graph = makeCrossroadGraph();
    const manager = new TrafficManager(graph, [makeLightAtCrossroad()]);
    const hash = vi.spyOn(graph, 'hash');

    for (let i = 0; i < 10; i++) manager.step();
    expect(hash).not.toHaveBeenCalled();
  });
});

describe('TrafficManager.syncControlCenters (cache maintenance)', () => {
  it('does not advance frameCount or change light states', () => {
    const graph = makeCrossroadGraph();
    const light1 = makeLightAtCrossroad();
    const light2 = new Light(new Point(50, 0), new Point(1, 0), 50);
    const manager = new TrafficManager(graph, [light1, light2]);
    const graphHash = graph.hash();

    // Fresh lights: nothing has stepped yet.
    for (let i = 0; i < 200; i++) manager.syncControlCenters(graphHash);
    expect(manager.frameCount).toBe(0);
    expect(light1.state).toBe('off');
    expect(light2.state).toBe('off');

    // Mid-cycle: the states set by the last step() survive any number of
    // cache-maintenance calls (i.e. any number of draws).
    manager.frameCount = 130;
    manager.step();
    const states = [light1.state, light2.state];
    for (let i = 0; i < 200; i++) manager.syncControlCenters(graphHash);
    expect(manager.frameCount).toBe(131);
    expect([light1.state, light2.state]).toEqual(states);
  });

  it('never computes the graph hash itself', () => {
    const graph = makeCrossroadGraph();
    const manager = new TrafficManager(graph, [makeLightAtCrossroad()]);
    const graphHash = graph.hash();
    const hash = vi.spyOn(graph, 'hash');

    manager.syncControlCenters(graphHash);
    manager.syncControlCenters(graphHash);
    expect(hash).not.toHaveBeenCalled();
  });

  it('reuses the control centers while graph and lights are unchanged', () => {
    const graph = makeCrossroadGraph();
    const light = makeLightAtCrossroad();
    const manager = new TrafficManager(graph, [light]);
    const graphHash = graph.hash();
    const built = manager.controlCenters;

    manager.syncControlCenters(graphHash);
    // An override changes neither the graph nor the light layout.
    manager.overrideLight(light, 'red');
    manager.syncControlCenters(graphHash);
    manager.step();

    expect(manager.controlCenters).toBe(built);
  });

  it('picks up a light added in place, which the next step() then drives', () => {
    const graph = makeCrossroadGraph();
    const markings: Light[] = [];
    const manager = new TrafficManager(graph, markings);
    expect(manager.controlCenters).toHaveLength(0);

    const light = makeLightAtCrossroad();
    markings.push(light);

    // Not managed until the cache-maintenance call sees it...
    manager.step();
    expect(light.state).toBe('off');

    // ...which registers it without setting its state...
    manager.syncControlCenters(graph.hash());
    expect(manager.controlCenters).toHaveLength(1);
    expect(light.state).toBe('off');

    // ...and the next step drives it.
    manager.step();
    expect(light.state).not.toBe('off');
  });

  it('rebuilds the control centers when the graph hash changes', () => {
    const graph = makeCrossroadGraph();
    const light = makeLightAtCrossroad();
    const manager = new TrafficManager(graph, [light]);
    const built = manager.controlCenters;

    // A fourth arm changes the graph hash.
    const west = new Point(-100, 0);
    graph.tryAddPoint(west);
    graph.tryAddSegment(new Segment(graph.points[0], west));
    manager.syncControlCenters(graph.hash());

    expect(manager.controlCenters).not.toBe(built);
    expect(manager.controlCenters).toHaveLength(1);
  });
});

describe('TrafficManager edge cases', () => {
  it('cycle with no lights does not throw', () => {
    const graph = makeCrossroadGraph();
    const manager = new TrafficManager(graph, []);
    expect(() => manager.step()).not.toThrow();
    expect(() => manager.syncControlCenters(graph.hash())).not.toThrow();
  });

  it('override all lights then release all restores cycling', () => {
    const graph = makeCrossroadGraph();
    const light = makeLightAtCrossroad();
    const manager = new TrafficManager(graph, [light]);
    manager.overrideLight(light, 'red');
    expect(light.overridden).toBe(true);

    manager.releaseAllOverrides();
    expect(light.overridden).toBe(false);

    manager.frameCount = 0;
    manager.step();
    expect(light.state).toBe('green');
  });

  it('crossroad detection with no intersections returns empty', () => {
    const p1 = new Point(0, 0);
    const p2 = new Point(100, 0);
    const graph = new Graph([p1, p2], [new Segment(p1, p2)]);
    const light = new Light(new Point(50, 0), new Point(1, 0), 50);
    const manager = new TrafficManager(graph, [light]);
    expect(manager.controlCenters).toHaveLength(0);
  });
});
