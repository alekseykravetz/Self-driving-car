// @vitest-environment jsdom
/**
 * The simulator page host builds a world in time slices and shows the
 * "Loading world…" overlay only when the build takes long enough to notice.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Graph } from '../../../../ts/math/graph/graph.js';
import { Point } from '../../../../ts/math/primitives/point.js';
import { Segment } from '../../../../ts/math/primitives/segment.js';
import {
  SimulatorPageHost,
  WORLD_OVERLAY_DELAY_MS,
} from '../../../../ts/simulator/views/simulatorPageHost.js';
import { StoreManager } from '../../../../ts/store/storeManager.js';
import { GenerationProgressElement } from '../../../../ts/ui/molecules/generationProgress.js';
import { LayoutToolbarElement } from '../../../../ts/ui/molecules/layoutToolbar.js';
import { WorldSetupElement } from '../../../../ts/ui/organisms/worldSetup.js';
import { loadWorldOrEmpty } from '../../../../ts/world/loader/loadWorld.js';
import { World } from '../../../../ts/world/world.js';
import { setupImageMock } from '../../../helpers/setupImageMock.js';

/** The elements every simulator page declares. */
function buildPage(opts: { overlay?: boolean } = {}): void {
  for (const id of [
    'gameCanvas',
    'networkCanvas',
    'miniMapCanvas',
    'cameraCanvas',
  ]) {
    const canvas = document.createElement('canvas');
    canvas.id = id;
    document.body.append(canvas);
  }
  document.body.append(new WorldSetupElement(), new LayoutToolbarElement());
  if (opts.overlay !== false) {
    document.body.append(new GenerationProgressElement());
  }
}

/** A saved world with two crossing streets. */
function savedWorld(): object {
  const center = new Point(0, 0);
  const arms = [
    new Point(0, 400),
    new Point(0, -400),
    new Point(400, 0),
    new Point(-400, 0),
  ];
  const world = new World(
    new Graph(
      [center, ...arms],
      arms.map((arm) => new Segment(center, arm)),
    ),
  );
  world.generate({ buildings: false, trees: false });
  return JSON.parse(JSON.stringify(world.toJSON())) as object;
}

describe('SimulatorPageHost world loading', () => {
  beforeEach(() => {
    setupImageMock();
    HTMLCanvasElement.prototype.getContext = vi.fn(
      () => null,
    ) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('finds the overlay the page declares', () => {
    buildPage();
    const host = new SimulatorPageHost();
    expect(host.generationProgress).toBeInstanceOf(GenerationProgressElement);
  });

  it('works on a page without the overlay', async () => {
    buildPage({ overlay: false });
    const host = new SimulatorPageHost();
    const saved = savedWorld();

    expect(host.generationProgress).toBeNull();
    await host.prebuildWorld(saved);

    const build = vi.spyOn(World, 'loadGen');
    expect(loadWorldOrEmpty(saved).roadBorders.length).toBeGreaterThan(0);
    expect(build).not.toHaveBeenCalled();
  });

  it('does not show the overlay for a world that builds quickly', async () => {
    buildPage();
    const host = new SimulatorPageHost();
    const overlay = host.generationProgress!;
    const start = vi.spyOn(overlay, 'start');

    await host.prebuildWorld(savedWorld());

    expect(start).not.toHaveBeenCalled();
    expect(overlay.hidden).toBe(true);
    // The delayed "show" is cancelled, not merely late.
    await new Promise((resolve) =>
      setTimeout(resolve, WORLD_OVERLAY_DELAY_MS + 50),
    );
    expect(start).not.toHaveBeenCalled();
  });

  it('shows the overlay once a build outlasts the delay, then hides it', async () => {
    buildPage();
    const host = new SimulatorPageHost();
    const overlay = host.generationProgress!;
    const start = vi.spyOn(overlay, 'start');
    const update = vi.spyOn(overlay, 'update');
    const finish = vi.spyOn(overlay, 'finish');
    const saved = savedWorld();
    const built = World.load(saved as World);
    // A build that keeps going until the delay has clearly passed…
    vi.spyOn(World, 'loadGen').mockImplementation(function* () {
      const began = Date.now();
      let step = 0;
      while (Date.now() - began < WORLD_OVERLAY_DELAY_MS + 120) {
        yield Math.min(1, step++ / 1000);
      }
      return built;
    });
    // …on a clock where every chunk overruns its slice, so the build gives
    // the browser (and the overlay's timer) a turn after each one.
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 20));
    let shownDuringBuild = false;
    update.mockImplementation(() => {
      shownDuringBuild ||= !overlay.hidden;
    });

    await host.prebuildWorld(saved);

    expect(start).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledWith('Loading world…');
    expect(shownDuringBuild).toBe(true);
    expect(update.mock.calls.length).toBeGreaterThan(0);
    for (const [progress] of update.mock.calls) {
      expect(progress.stage).toBe('roads');
      expect(progress.fraction).toBeGreaterThanOrEqual(0);
      expect(progress.fraction).toBeLessThanOrEqual(1);
    }
    expect(finish).toHaveBeenCalledTimes(1);
    expect(overlay.hidden).toBe(true);
    // The world the simulator then loads is the one that was built.
    expect(loadWorldOrEmpty(saved)).toBe(built);
  });

  it('leaves a missing or broken world for the simulator to report', async () => {
    buildPage();
    const host = new SimulatorPageHost();

    await expect(host.prebuildWorld(null)).resolves.toBeUndefined();
    await expect(host.prebuildWorld({ nope: true })).resolves.toBeUndefined();
    expect(host.generationProgress!.hidden).toBe(true);
  });

  it('prebuilds the world the simulators open at start-up', async () => {
    buildPage();
    const host = new SimulatorPageHost();
    const saved = savedWorld();
    vi.spyOn(StoreManager, 'getActiveWorld').mockReturnValue(null);
    vi.spyOn(StoreManager, 'getEditorWorld').mockReturnValue(saved);

    await host.prebuildActiveWorld();

    const build = vi.spyOn(World, 'loadGen');
    loadWorldOrEmpty(saved);
    expect(build).not.toHaveBeenCalled();
  });

  it('prefers the active store world over the editor world', async () => {
    buildPage();
    const host = new SimulatorPageHost();
    const active = savedWorld();
    const editor = savedWorld();
    vi.spyOn(StoreManager, 'getActiveWorld').mockReturnValue(active);
    vi.spyOn(StoreManager, 'getEditorWorld').mockReturnValue(editor);

    await host.prebuildActiveWorld();

    const build = vi.spyOn(World, 'loadGen');
    loadWorldOrEmpty(active);
    expect(build).not.toHaveBeenCalled();
    loadWorldOrEmpty(editor);
    expect(build).toHaveBeenCalledTimes(1);
  });
});
