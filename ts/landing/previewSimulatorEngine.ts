import { StoreManager } from '../store/storeManager.js';
import { loadWorld } from '../world/loader/loadWorld.js';
import type { World } from '../world/world.js';
import { Car } from '../car/car.js';
import type { CarInfo } from '../car/car.js';
import type { SensorTrafficControl } from '../car/sensors/sensor.js';
import { Viewport } from '../viewport/viewport.js';
import { SpatialHashGrid } from '../math/spatialGrid.js';
import type { GridSegment } from '../math/spatialGrid.js';
import { TrafficControlGrid } from '../math/trafficControlGrid.js';
import {
  buildRoadBorders,
  queryBordersNearCar,
} from '../simulation/spatialGridUtils.js';
import {
  buildTrafficControls,
  queryTrafficControlsNearCar,
} from '../simulation/trafficControlUtils.js';
import { getRandomColor } from '../math/color.js';
import { carAngleFromDirection } from '../math/direction.js';
import { Point } from '../math/primitives/point.js';
import { scale } from '../math/utils.js';
import type { VisibleWorldRect } from '../math/primitives/rect.js';
import { pointInView } from '../world/worldViewCulling.js';
import type { Segment } from '../math/primitives/segment.js';
import { FrameLoop } from '../rendering/frameLoop.js';
import { drawCar } from '../car/rendering/carRenderer.js';

/** Cell size (world px) for the border / traffic-control spatial grids. */
const GRID_CELL_SIZE = 150;
/** Number of cars auto-spawned into the showcase. */
const PREVIEW_CAR_COUNT = 20;
/** Cars crash into road borders as well as each other in the showcase. */
const PREVIEW_BORDER_COLLISION = true;
/** How quickly the camera eases toward the swarm centroid (0..1 per frame). */
const CAMERA_EASE = 0.06;
/** Store worlds preferred for the showcase, most-preferred first. */
const PREFERRED_WORLDS = ['Ashkelon_part.world', 'Ashkelon_city.world'];
/** Cars spawn (and respawn) only on road segments within this radius (world px)
 * of a randomly chosen anchor, so the swarm stays clustered on screen instead
 * of scattering across a whole city map. */
const CLUSTER_RADIUS = 2000;
/** Fall back to the whole road network if the anchor cluster is too sparse. */
const MIN_CLUSTER_SEGMENTS = 4;
/** Extra world px added to the render circle so items straddling the card's
 * corners still draw. */
const RENDER_RADIUS_MARGIN = 400;

/**
 * Non-interactive simulation engine used by the landing-page preview.
 * The canvas is the only browser-owned surface; all simulation state lives here
 * so the custom element remains a lifecycle and resize adapter.
 */
export class PreviewSimulatorEngine {
  #canvas: HTMLCanvasElement;
  #ctx: CanvasRenderingContext2D;

  #world: World | null = null;
  #viewport: Viewport | null = null;
  #cars: Car[] = [];
  #configs: CarInfo[] = [];

  #roadBorders: GridSegment[] = [];
  #borderGrid = new SpatialHashGrid(GRID_CELL_SIZE);
  #trafficGrid = new TrafficControlGrid(GRID_CELL_SIZE);

  #clusterSegments: Segment[] = [];
  #camera = new Point(0, 0);
  #initialized = false;
  #running = false;
  #paused: boolean;
  // The preview is decorative: a frame that throws stops the showcase and is
  // logged, without the page-error banner the simulator pages show.
  #failed = false;
  #loop = new FrameLoop({
    step: () => this.#update(),
    render: () => this.#draw(),
    onError: (error) => {
      this.#failed = true;
      console.error('Preview: stopped on an error.', error);
    },
  });

  constructor({
    canvas,
    paused,
  }: {
    canvas: HTMLCanvasElement;
    paused: boolean;
  }) {
    this.#canvas = canvas;
    this.#ctx = canvas.getContext('2d')!;
    this.#paused = paused;
  }

  get isRunning(): boolean {
    return this.#running;
  }

  /** Start (or resume) the showcase loop, initializing the world on first use. */
  async activate(): Promise<void> {
    if (this.#running || this.#failed) return;
    if (!this.#initialized) await this.#init();
    if (!this.#world) return;

    this.#running = true;
    if (this.#paused) {
      // Deterministic single frame for screenshots; no animation loop.
      this.#draw();
      return;
    }
    this.#loop.start();
  }

  /** Stop the showcase loop (leaves the last frame painted on the canvas). */
  deactivate(): void {
    this.#running = false;
    this.#loop.stop();
  }

  resize(): void {
    const host = this.#canvas.parentElement;
    const w = Math.max(
      1,
      Math.round(host?.clientWidth || this.#canvas.clientWidth),
    );
    const h = Math.max(
      1,
      Math.round(host?.clientHeight || this.#canvas.clientHeight),
    );
    if (this.#canvas.width === w && this.#canvas.height === h) return;
    this.#canvas.width = w;
    this.#canvas.height = h;
    if (this.#viewport) {
      this.#viewport.center = new Point(w / 2, h / 2);
      if (!this.#running && !this.#failed) this.#draw();
    }
  }

  // ── Setup ────────────────────────────────────────────

  async #init(): Promise<void> {
    this.#initialized = true;
    await StoreManager.init();

    const worldInfo = await this.#pickWorld();
    if (!worldInfo) return;

    // A world that fails to load leaves the preview empty; the landing page
    // itself (with the Store panel that can remove the world) still works.
    const loaded = loadWorld(worldInfo);
    if (!loaded.ok) {
      console.error(`Preview: world not loaded: ${loaded.error}.`);
      return;
    }
    this.#world = loaded.value;
    this.#configs = this.#pickCarConfigs();

    this.#viewport = new Viewport(
      this.#canvas,
      this.#world.zoom,
      this.#world.offset,
    );

    this.#roadBorders = buildRoadBorders(this.#world);
    this.#borderGrid.build(this.#roadBorders);
    this.#trafficGrid.rebuild(buildTrafficControls(this.#world));

    this.#clusterSegments = this.#buildCluster();
    this.#spawnCars();

    const c = this.#swarmCentroid();
    this.#camera = c;
    this.#viewport.offset.x = -c.x;
    this.#viewport.offset.y = -c.y;
  }

  /** Road segments within {@link CLUSTER_RADIUS} of a random anchor. */
  #buildCluster(): Segment[] {
    const segments = this.#world?.graph.segments ?? [];
    if (segments.length === 0) return [];

    const anchor = segments[Math.floor(Math.random() * segments.length)];
    const ax = (anchor.p1.x + anchor.p2.x) / 2;
    const ay = (anchor.p1.y + anchor.p2.y) / 2;
    const r2 = CLUSTER_RADIUS * CLUSTER_RADIUS;
    const near = segments.filter((s) => {
      const mx = (s.p1.x + s.p2.x) / 2;
      const my = (s.p1.y + s.p2.y) / 2;
      const dx = mx - ax;
      const dy = my - ay;
      return dx * dx + dy * dy <= r2;
    });
    return near.length >= MIN_CLUSTER_SEGMENTS ? near : segments;
  }

  /**
   * Pick a store world with roads, preferring the curated city maps. Only the
   * chosen world's body is fetched: the list rows say which worlds have roads.
   */
  async #pickWorld(): Promise<object | null> {
    const worlds = StoreManager.getAllWorlds();
    const withRoads = async (id: string): Promise<object | null> => {
      const data = await StoreManager.loadWorldData(id);
      return data && this.#hasRoads(data) ? data : null;
    };

    for (const name of PREFERRED_WORLDS) {
      // A road count of 0 rules a world out; `null` means "not known yet".
      const match = worlds.find((w) => w.name === name && w.roadCount !== 0);
      const data = match ? await withRoads(match.id) : null;
      if (data) return data;
    }

    const activeId = StoreManager.getActiveWorldId();
    const active = activeId ? await withRoads(activeId) : null;
    if (active) return active;

    for (const w of worlds) {
      if (w.roadCount === 0) continue;
      const data = await withRoads(w.id);
      if (data) return data;
    }
    return null;
  }

  #hasRoads(worldInfo: object): boolean {
    const g = (worldInfo as { graph?: { segments?: unknown[] } }).graph;
    return Boolean(g?.segments && g.segments.length > 0);
  }

  /** All store cars (bundled + user-loaded), falling back to the active set. */
  #pickCarConfigs(): CarInfo[] {
    const stored = StoreManager.getAllCars().map((c) => c.data);
    if (stored.length > 0) return stored;
    return StoreManager.getActiveCars();
  }

  // ── Spawning ─────────────────────────────────────────

  #spawnCars(): void {
    this.#cars = [];
    for (let i = 0; i < PREVIEW_CAR_COUNT; i++) {
      const car = this.#makeCar();
      if (car) this.#cars.push(car);
    }
  }

  /** Build one car at a random road point, or null if the world has no roads. */
  #makeCar(): Car | null {
    if (!this.#world || this.#configs.length === 0) return null;
    const segments = this.#clusterSegments;
    if (segments.length === 0) return null;

    const segment = segments[Math.floor(Math.random() * segments.length)];
    const t = 0.1 + Math.random() * 0.8;
    const point = new Point(
      segment.p1.x + (segment.p2.x - segment.p1.x) * t,
      segment.p1.y + (segment.p2.y - segment.p1.y) * t,
    );
    const flip = !segment.oneWay && Math.random() < 0.5;
    const angle = this.#headingForSegment(segment) + (flip ? Math.PI : 0);

    const car = new Car({
      controlType: 'AI',
      x: point.x,
      y: point.y,
      angle,
      color: getRandomColor(),
    });
    car.load(this.#configs[Math.floor(Math.random() * this.#configs.length)]);
    return car;
  }

  #headingForSegment(segment: Segment): number {
    const segDir = segment.directionVector();
    const dir = segment.oneWay ? segDir : new Point(-segDir.x, -segDir.y);
    return carAngleFromDirection(dir);
  }

  // ── Simulation step ──────────────────────────────────

  #update(): void {
    if (!this.#world || !this.#viewport) return;

    // One world step per simulation step (traffic-light clock).
    this.#world.update();

    for (let i = 0; i < this.#cars.length; i++) {
      const car = this.#cars[i];
      if (car.damaged) {
        const fresh = this.#makeCar();
        if (fresh) this.#cars[i] = fresh;
        continue;
      }

      const borders = PREVIEW_BORDER_COLLISION
        ? queryBordersNearCar(this.#borderGrid, car)
        : [];
      const carObstacles = this.#collectCarObstacles(car, i);
      const trafficControls: SensorTrafficControl[] = car.sensor?.stateAware
        ? queryTrafficControlsNearCar(this.#trafficGrid, car)
        : [];

      if (car.sensor?.stateAware) {
        car.update(borders, trafficControls, carObstacles);
      } else {
        car.update([...borders, ...carObstacles], trafficControls);
      }
    }

    const c = this.#swarmCentroid();
    this.#camera.x += (c.x - this.#camera.x) * CAMERA_EASE;
    this.#camera.y += (c.y - this.#camera.y) * CAMERA_EASE;
    this.#viewport.offset.x = -this.#camera.x;
    this.#viewport.offset.y = -this.#camera.y;
  }

  /** O(n^2) neighbour scan — trivial at ~20 cars. */
  #collectCarObstacles(_car: Car, index: number): Point[][] {
    const result: Point[][] = [];
    for (let j = 0; j < this.#cars.length; j++) {
      if (j === index) continue;
      const other = this.#cars[j];
      if (other.damaged) continue;
      result.push(other.polygon);
    }
    return result;
  }

  #swarmCentroid(): Point {
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (const car of this.#cars) {
      if (car.damaged) continue;
      sx += car.x;
      sy += car.y;
      n++;
    }
    if (n === 0) return new Point(this.#camera.x, this.#camera.y);
    return new Point(sx / n, sy / n);
  }

  // ── Render ───────────────────────────────────────────

  #draw(): void {
    if (!this.#world || !this.#viewport) return;

    this.#viewport.reset();
    const viewPoint = scale(this.#viewport.getOffset(), -1);
    // The one visible rectangle of this frame.
    const visible = this.#viewport.getVisibleBounds();

    this.#world.draw(this.#ctx, {
      viewPoint,
      showStartMarkings: false,
      screenBounds: visible,
      renderRadius: this.#fullViewRenderRadius(visible),
    });

    for (const car of this.#cars) {
      if (car.damaged || !pointInView(car, visible)) continue;
      drawCar(this.#ctx, car.toDrawData(), { showMask: true });
    }
  }

  /** Render circle sized to reach the card's farthest corner. */
  #fullViewRenderRadius(b: VisibleWorldRect): number {
    const halfW = (b.maxX - b.minX) / 2;
    const halfH = (b.maxY - b.minY) / 2;
    return Math.hypot(halfW, halfH) + RENDER_RADIUS_MARGIN;
  }
}
