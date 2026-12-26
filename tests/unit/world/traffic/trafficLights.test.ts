import { describe, it, expect, vi } from 'vitest';
import { Graph } from '../../../../ts/math/graph/graph.js';
import { Point } from '../../../../ts/math/primitives/point.js';
import { Segment } from '../../../../ts/math/primitives/segment.js';
import { SIMULATION_FPS } from '../../../../ts/math/worldUnits.js';
import { Light } from '../../../../ts/world/markings/light.js';
import type { LightState } from '../../../../ts/world/markings/light.js';
import { TrafficLights } from '../../../../ts/world/traffic/trafficLights.js';

/** A T-junction in the origin with arms to the north, south and east. */
function makeCrossroadGraph(): Graph {
  const center = new Point(0, 0);
  const arms = [new Point(0, 900), new Point(0, -900), new Point(900, 0)];
  return new Graph(
    [center, ...arms],
    arms.map((arm) => new Segment(center, arm)),
  );
}

/** Lights before the junction: two that meet head-on and one from the side. */
const fromSouth = (): Light =>
  new Light(new Point(0, 60), new Point(0, -1), 50);
const fromNorth = (): Light =>
  new Light(new Point(0, -60), new Point(0, 1), 50);
const fromEast = (): Light => new Light(new Point(60, 0), new Point(-1, 0), 50);

function run(lights: TrafficLights, seconds: number): void {
  for (let i = 0; i < seconds * SIMULATION_FPS; i++) lights.step();
}

/** Every state a light shows in a row, with the seconds it lasts. */
function phasesOf(
  traffic: TrafficLights,
  light: Light,
  seconds: number,
): [LightState, number][] {
  const phases: [LightState, number][] = [];
  for (let i = 0; i < seconds * SIMULATION_FPS; i++) {
    traffic.step();
    const last = phases.at(-1);
    if (last?.[0] === light.state) last[1] += 1 / SIMULATION_FPS;
    else phases.push([light.state, 1 / SIMULATION_FPS]);
  }
  return phases;
}

describe('TrafficLights', () => {
  it('has nothing to do in a world without lights', () => {
    const traffic = new TrafficLights(makeCrossroadGraph(), []);
    expect(traffic.layout.junctions).toHaveLength(0);
    expect(traffic.steps).toBe(0);
    run(traffic, 1);
    expect(traffic.steps).toBe(SIMULATION_FPS);
  });

  it('makes one junction of the lights around it, head-on ones together', () => {
    const lights = [fromSouth(), fromNorth(), fromEast()];
    const traffic = new TrafficLights(makeCrossroadGraph(), lights);
    expect(traffic.layout.junctions.map((j) => j.map((p) => p.length))).toEqual(
      [[2, 1]],
    );
  });

  it('gives every direction the same time, and never two at once', () => {
    const lights = [fromSouth(), fromNorth(), fromEast()];
    const [south, north, east] = lights;
    const traffic = new TrafficLights(makeCrossroadGraph(), lights);
    for (let i = 0; i < 120 * SIMULATION_FPS; i++) {
      traffic.step();
      expect(north.state).toBe(south.state);
      expect([south.state, east.state]).toContain('red');
    }
  });

  it('counts its phases in simulated seconds', () => {
    const light = fromSouth();
    const traffic = new TrafficLights(makeCrossroadGraph(), [
      light,
      fromEast(),
    ]);
    const phases = phasesOf(traffic, light, 60);
    expect(phases.map(([state]) => state).slice(0, 4)).toEqual([
      'green',
      'yellow',
      'red',
      'green',
    ]);
    // Red: 2 s to clear, 15 s of green and 3 s of yellow for the others, 2 s.
    [15, 3, 22].forEach((seconds, i) =>
      expect(phases[i][1]).toBeCloseTo(seconds, 1),
    );
  });

  it('a light that stands alone turns red too', () => {
    const light = fromSouth();
    const traffic = new TrafficLights(makeCrossroadGraph(), [light]);
    expect(phasesOf(traffic, light, 60).map(([state]) => state)).toContain(
      'red',
    );
  });

  it('works on a road without a junction', () => {
    const [a, b] = [new Point(-900, 0), new Point(900, 0)];
    const graph = new Graph([a, b], [new Segment(a, b)]);
    const light = new Light(new Point(0, 0), new Point(1, 0), 50);
    const traffic = new TrafficLights(graph, [light]);
    expect(phasesOf(traffic, light, 60).map(([state]) => state)).toContain(
      'red',
    );
  });

  it('a light that is far from every road stays off', () => {
    const light = new Light(new Point(5000, 5000), new Point(0, 1), 50);
    const traffic = new TrafficLights(makeCrossroadGraph(), [light]);
    run(traffic, 1);
    expect(light.state).toBe('off');
  });

  it('leaves a light that is set by hand alone, and switches the others', () => {
    const [light, other] = [fromSouth(), fromEast()];
    const traffic = new TrafficLights(makeCrossroadGraph(), [light, other]);
    light.override('off');
    const seen = new Set<LightState>();
    for (let i = 0; i < 60 * SIMULATION_FPS; i++) {
      traffic.step();
      expect(light.state).toBe('off');
      seen.add(other.state);
    }
    expect([...seen].sort()).toEqual(['green', 'red', 'yellow']);

    light.releaseOverride();
    traffic.step();
    expect(light.state).not.toBe('off');
  });

  it('overrideAll() and releaseAll() set and release every light', () => {
    const lights = [fromSouth(), fromEast()];
    const traffic = new TrafficLights(makeCrossroadGraph(), lights);
    traffic.overrideAll('green');
    run(traffic, 1);
    expect(lights.map((l) => [l.state, l.overridden])).toEqual([
      ['green', true],
      ['green', true],
    ]);

    traffic.releaseAll();
    traffic.step();
    expect(lights.map((l) => [l.state, l.overridden])).toEqual([
      ['green', false],
      ['red', false],
    ]);
  });

  it('never computes the graph hash', () => {
    const graph = makeCrossroadGraph();
    const hash = vi.spyOn(graph, 'hash');
    const traffic = new TrafficLights(graph, [fromSouth()]);
    traffic.step();
    traffic.sync(0);
    traffic.sync(1);
    traffic.step();
    expect(hash).not.toHaveBeenCalled();
  });
});

describe('TrafficLights.sync', () => {
  it('moves no time and changes no light, however often it runs', () => {
    const lights = [fromSouth(), fromEast()];
    const traffic = new TrafficLights(makeCrossroadGraph(), lights);
    for (let i = 0; i < 200; i++) traffic.sync(0);
    expect(traffic.steps).toBe(0);
    expect(lights.map((l) => l.state)).toEqual(['off', 'off']);

    run(traffic, 16);
    const states = lights.map((l) => l.state);
    expect(states).toEqual(['yellow', 'red']);
    for (let i = 0; i < 200; i++) traffic.sync(0);
    expect(traffic.steps).toBe(16 * SIMULATION_FPS);
    expect(lights.map((l) => l.state)).toEqual(states);
  });

  it('keeps the junctions while the graph and the lights are unchanged', () => {
    const light = fromSouth();
    const traffic = new TrafficLights(makeCrossroadGraph(), [light]);
    const built = traffic.layout;
    traffic.sync(0);
    // A light set by hand is still the same light in the same place.
    light.override('red');
    traffic.sync(0);
    traffic.step();
    expect(traffic.layout).toBe(built);
  });

  it('sees a light that is added in place, turned or moved', () => {
    const markings: Light[] = [];
    const traffic = new TrafficLights(makeCrossroadGraph(), markings);
    const light = fromSouth();
    markings.push(light);

    traffic.step();
    expect(light.state).toBe('off');
    traffic.sync(0);
    expect(traffic.layout.junctions).toHaveLength(1);
    expect(light.state).toBe('off');
    traffic.step();
    expect(light.state).toBe('green');

    const south = traffic.layout.linkOfLight[0];
    light.directionVector = new Point(0, 1);
    traffic.sync(0);
    expect(traffic.layout.linkOfLight[0]).not.toBe(south);
  });

  it('finds the junctions again when the graph revision changes', () => {
    const graph = makeCrossroadGraph();
    const traffic = new TrafficLights(graph, [fromSouth()]);
    const built = traffic.layout;
    const west = new Point(-900, 0);
    graph.tryAddPoint(west);
    graph.tryAddSegment(new Segment(graph.points[0], west));

    traffic.sync(1);

    expect(traffic.layout).not.toBe(built);
    expect(traffic.layout.junctions).toHaveLength(1);
  });
});
