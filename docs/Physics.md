# Car Physics & Perception

The `ts/car/` directory implements vehicle dynamics, environmental perception via ray-casting, and multiple control input systems.

---

## Car Class (`ts/car/car.ts`)

### Class Structure

```typescript
interface CarConstructorOptions {
  x: number;
  y: number;
  width?: number; // Default: 25 (~1.8m at 14px/m)
  height?: number; // Default: 63 (~4.5m at 14px/m)
  controlType?: string; // 'AI' | 'KEYS' | 'DUMMY'
  angle?: number; // Starting heading (radians, 0 = up)
  maxSpeed?: number; // Default: 3.24 (~50 km/h)
  acceleration?: number; // Default: 0.01
  friction?: number; // Default: 0.002
  color?: string; // Body color
  hiddenLayers?: number[]; // Neural network hidden layers (default: [6])
  sensor?: SensorConfig; // Ray-casting config
  physicsModel?: PhysicsModel; // 'arcade' (default) | 'realistic' — see "Physics Model" below
}

interface CarInfo {
  brain?: unknown; // Opaque brain data (serialized via CarBrainAdapter)
  maxSpeed: number;
  friction: number;
  acceleration: number;
  width: number;
  height: number;
  hiddenLayers?: number[];
  sensor: SensorConfig;
  physicsModel?: PhysicsModel; // Defaults to 'arcade'; omitted on legacy .car files
}

type PhysicsModel = 'arcade' | 'realistic';

interface SensorConfig {
  rayCount: number;
  raySpread: number;
  rayLength: number;
  rayOffset: number;
  stateAware?: boolean; // Defaults to false; omitted on legacy .car files
}

class Car {
  // Position & motion
  x: number; // World X position
  y: number; // World Y position
  angle: number; // Heading (radians, 0 = up, positive = clockwise)
  speed: number; // Current speed (px/frame)

  // Configuration
  width: number; // Body width for polygon generation
  height: number; // Body height for polygon generation
  maxSpeed: number; // Speed cap (forward)
  acceleration: number; // Speed gain per frame when accelerating
  friction: number; // Speed loss per frame (always applied)
  physicsModel: PhysicsModel; // 'arcade' (default) | 'realistic'
  color: string; // Car body color

  // State
  damaged: boolean; // True after collision → stops moving (unless collision mode)
  fitness: number; // Accumulated distance score for genetic algorithm
  type: string; // 'AI' | 'KEYS' | 'DUMMY'
  name: string; // Display label (pool rank, "Player 1", etc.)
  progress: number; // Race progress (0-1, corridor-based)
  finishTime: number | null; // Frame when car finished race

  // Components
  sensor: Sensor | null; // Only for AI/KEYS cars (ray-caster)
  brain: NeuralNetwork | null; // Only for AI cars
  controls: Controls; // Input handler (keyboard, AI, or dummy)
  polygon: Point[]; // Collision boundary (4 rotated corners)

  // Methods
  update(polygons: Point[][]): void; // Per-frame physics + collision
  draw(ctx, drawSensor?, drawMask?): void; // Render car
  load(info: CarInfo): void; // Apply config to this car
  toInfo(): CarInfo; // Serialize to CarInfo
  respawn(startInfo: { x: number; y: number; angle: number }): void; // Reset position keeping brain (human backprop)
}
```

### Human Backpropagation Fields

The `Car` class has additional private fields used by the Human Backpropagation
mode (`html/human-training.html`):

| Field                    | Type                                | Purpose                                                                                                               |
| ------------------------ | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `#learningFromHuman`     | `boolean`                           | When true, train the brain each frame to imitate human keypresses via `CarBrainAdapter.trainStep`                     |
| `#autopilot`             | `boolean`                           | When true, the brain drives the car; a live human keypress overrides it as a DAgger correction (and trains the brain) |
| `#learningRate`          | `number`                            | Per-frame STE update rate (default 0.1, adjustable from the panel)                                                    |
| `#lastBrainOutput`       | `{ forward, left, right, reverse }` | The brain's most recent prediction, exposed for accuracy display                                                      |
| `#brainChangedThisFrame` | `boolean`                           | True when `trainStep` updated at least one weight/bias this frame; exposed for the panel's brain-activity dot         |

The forward pass in `#processBrain()` **always** runs (so `#lastBrainOutput` is
fresh for the visualizer/accuracy even in human mode). Brain output is applied
to controls when `useBrain` (AI) or `#autopilot` (KEYS car), except that in
autopilot a live human keypress overrides the brain for that frame (a DAgger
correction). `trainStep` (via `CarLearningManager.learn`) is called only when
not damaged, learning is not paused (L-key toggle), and the frame is **novel**
(a new sensor state or a control change) — steady cruising/idle frames are
skipped so a held input never retrains the same pattern every frame. In
autopilot, learning happens only while the human is actively correcting (never
from the brain's own output). When autopilot is engaged, `Car.setAutopilot(true)`
sets `controls.frozen = true` so the keyboard no longer writes the _effective_
controls (the brain does), while `Controls` still tracks the raw human key holds
via its `humanControls` getter so DAgger can read corrections. When autopilot is
**disengaged**, `Car.setAutopilot(false)` resets all four controls to `false`
so the car stops immediately (the brain's last output doesn't linger as
phantom forward movement). See [NeuralNetwork.md § Online Imitation Learning](NeuralNetwork.md#online-imitation-learning-networktrainstep).

### Learning toggle (L key)

Learning is **ON by default** when the car is created. Press **L** to toggle
learning on/off without stopping driving. When learning is paused
(`#learningFromHuman = false`), the brain's weights are frozen — driving the
car does not train the network, but the forward pass still runs so the
visualizer and accuracy display keep working. The panel shows **LEARNING**
(green) or **PAUSED** (orange), and the shortcuts toolbar L indicator reflects
the state. The toggle is wired via `KeyboardManager` as a `toggle` binding with
`latchOnly: true` (press-to-toggle: each keydown flips the state, keyup is a
no-op — the state persists after releasing L); `KeyboardManager.setToggleActive('keyLearn', true)` initialises the indicator
to active after the car is created.

### `trainStep` return value

`CarBrainAdapter.trainStep` returns `boolean` — `true` if any weight or bias was
updated this step (at least one output neuron had a non-zero error), `false`
otherwise. `Car.#processBrain` captures this into `#brainChangedThisFrame`,
which the panel reads to pulse a brain-activity dot: the dot lights green only
on frames where the brain actually learned something.

### Rolling-window accuracy

Accuracy is tracked over a **rolling 120-frame window** (≈ 2 seconds at 60 fps),
not cumulatively. This ensures the percentage reflects recent driving
conditions — when the user switches from forward-only to dodging traffic
(pressing left/right), the percentage drops quickly to reveal mismatches
instead of being diluted by hundreds of forward-only frames. Per-channel
accuracy (↑/←/→/↓ each with their own %) is shown under each key indicator in
the panel, making it clear which controls the brain has learned and which it
still struggles with. Accuracy compares the brain's prediction to the human's
raw key holds, so it keeps updating while you correct the brain during autopilot
(DAgger); it freezes on idle frames and clears to `—` only when the car is
damaged.

### Panel info displays

The `<human-training-panel>` shows live training information beyond the
accuracy metrics:

| Display          | Source                                                      | Update frequency |
| ---------------- | ----------------------------------------------------------- | ---------------- |
| Car speed        | `pxPerFrameToKmh(car.speed)`                                | Every frame      |
| Brain activity   | `car.brainChangedThisFrame`                                 | Every frame      |
| Training frames  | Frames the brain actually trained (`brainChangedThisFrame`) | On training      |
| Per-channel %    | Rolling 120-frame window                                    | Every frame      |
| Learning state   | `car.learningFromHuman`                                     | On toggle (L)    |
| Autopilot banner | `car.autopilot`                                             | On toggle        |

---

## Movement Model

Each car picks one of two physics models via the `physicsModel` field
(`'arcade' | 'realistic'`, default `'arcade'`):

- **`'arcade'`** — the original constant-rate model (constant acceleration,
  constant friction, fixed steering rate, hard speed clamp). Every saved/trained
  brain predates this field and loads as `'arcade'`, so existing `.car` files
  and `bestPool` entries drive identically to before this feature existed.
- **`'realistic'`** — opt-in model with engine power taper, dedicated braking,
  speed-proportional steering, and quadratic aerodynamic drag (see
  [Realistic Physics Model](#realistic-physics-model-physicsmodel-realistic)
  below). It only changes the _formulas_ applied to a car's existing
  `maxSpeed`/`acceleration`/`friction`/dimensions — no new numeric fields are
  required, and the same `DEFAULT_CAR_CONFIG` values already represent
  realistic real-world scale (see [Default Parameters](#default-parameters)).

The brain interface (4 boolean NN outputs) is unaffected by the physics model,
so a brain trained under one model can be swapped to the other — only the
_feel_ of driving changes, not the network's input/output shape.

### World Units

The world scale is defined in `ts/math/utils.ts`:

```typescript
const WORLD_PIXELS_PER_METER = 14;
```

This means:

| World value | Real distance |
| ----------- | ------------- |
| 1px         | 0.071m        |
| 14px        | 1m            |
| 49px        | 3.5m lane     |
| 98-100px    | 2-lane road   |

The default car is sized from real dimensions:

| Real size | World size |
| --------- | ---------- |
| 1.8m wide | 25px wide  |
| 4.5m long | 63px long  |

### Unit Formulas

The simulation updates once per animation frame. At the target 60 FPS:

```
meters = pixels / WORLD_PIXELS_PER_METER
pixels = meters * WORLD_PIXELS_PER_METER

m/s = pxPerFrame * 60 / WORLD_PIXELS_PER_METER
km/h = pxPerFrame * 60 / WORLD_PIXELS_PER_METER * 3.6

pxPerFrame = km/h / 3.6 * WORLD_PIXELS_PER_METER / 60
pxPerFrame = km/h * 0.0648148    // when WORLD_PIXELS_PER_METER = 14

px/frame² = m/s² * WORLD_PIXELS_PER_METER / 60²
px/frame² = m/s² * 0.0038889     // when WORLD_PIXELS_PER_METER = 14
```

### Arcade Physics Model (`physicsModel: 'arcade'`, default)

Each frame, `Car.#move()` executes this sequence:

### 1. Acceleration

```
if (controls.forward) speed += acceleration
if (controls.reverse) speed -= acceleration
```

### 2. Speed Capping

```
if (speed > maxSpeed) speed = maxSpeed
if (speed < -maxSpeed / 2) speed = -maxSpeed / 2   // Reverse is 50% of forward
```

### 3. Friction (always applied)

```
if (speed > 0) speed -= friction
if (speed < 0) speed += friction
if (|speed| < friction) speed = 0    // Prevent oscillation around zero
```

### 4. Steering

Steering is handled by `Car.#applySteering()` (not by CarPhysics), because the
tilt behavior differs by control type:

- **Digital sources** (`analogSteering()` is `null` — keyboard, brain, dummy): left/right angle modification
- **Analog sources** (the phone and webcam controls): `analogSteering()` returns the tilt

`Car` asks its `ControlSource` and never tests which class it is.

```typescript
// Car.#applySteering() — simplified
if (speed != 0):
  flip = (speed > 0) ? 1 : -1       // Reverse flips steering direction
  if (controls.left)  angle += 0.03 * flip
  if (controls.right) angle -= 0.03 * flip
```

### 5. Position Update (CarPhysics.update / CarPhysics.move)

```
x -= sin(angle) * speed    // Heading-based movement
y -= cos(angle) * speed    // Y-axis inverted (up = negative Y)
```

### Key Behaviors

- Steering only works when the car is moving (speed ≠ 0)
- Reverse steering is inverted (turning left while reversing turns the car right in world space)
- Friction brings the car to a natural stop when no input is applied
- Maximum reverse speed is 50% of forward max speed
- Steering rate is fixed at 0.03 rad/frame (~1.7°/frame at 60 FPS)
- Because friction is always applied, the default forward net acceleration is
  `0.01 - 0.002 = 0.008 px/frame²` while the accelerator is held.

### Realistic Physics Model (`physicsModel: 'realistic'`)

Implemented by `CarPhysics.#moveRealistic()` (`ts/car/physics/carPhysics.ts`),
with constants centralized in `ts/car/config.ts`. It replaces steps 1-4 above
with:

**1. Braking vs. accelerating.** Pressing the control that opposes the car's
current direction of motion (e.g. reverse while still moving forward) applies
a dedicated brake deceleration instead of the normal engine acceleration:

```
brakeDecel = acceleration * REALISTIC_BRAKE_FORCE_RATIO   // 3x acceleration
```

This models a driver stepping on the brake pedal rather than just lifting off
the gas, so slowing from speed feels distinctly quicker than coasting.

**2. Engine power taper.** When the control continues in the current direction
of motion, the acceleration applied shrinks as the car approaches `maxSpeed`
(engines make less usable power near their top speed):

```
taper = max(0, 1 - (|speed| / maxSpeed) ** REALISTIC_ENGINE_TAPER_EXPONENT)   // exponent = 2
effectiveAcceleration = acceleration * taper
```

A car accelerates briskly from a stop and tapers off smoothly near `maxSpeed`,
instead of accelerating at a constant rate right up to a hard clamp.

**3. Quadratic aerodynamic drag.** Friction is no longer a flat per-frame
constant; it grows with the square of speed, auto-scaled so the drag at
`maxSpeed` is roughly double the base rolling resistance:

```
drag = friction + (friction / maxSpeed ** 2) * speed ** 2
```

**4. Speed-proportional steering.** `Car.#applySteering()` computes the turn
rate from the car's current speed instead of a fixed constant:

```
REALISTIC_STEER_RATE = STEERING_SPEED / DEFAULT_CAR_CONFIG.maxSpeed   // ≈ 0.00926
turnRate = REALISTIC_STEER_RATE * |speed|
```

This fixes the "unreal" feel of a car pivoting at the same rate whether
crawling or at top speed — real cars turn more sharply at low speed and less
sharply at high speed. `REALISTIC_STEER_RATE` is calibrated against the
default `maxSpeed` so a car with the default config turns at roughly the same
rate as the arcade model when driving at full speed.

Speed capping (step 2) is unchanged — both models still hard-clamp to
`maxSpeed` / `-maxSpeed / 2`.

### Default Parameters

| Parameter      | Default  | Real-world meaning                | Description                             |
| -------------- | -------- | --------------------------------- | --------------------------------------- |
| `maxSpeed`     | 3.24     | ~50 km/h                          | Maximum forward velocity                |
| `acceleration` | 0.01     | ~2.57 m/s² before friction        | Speed increase per frame                |
| `friction`     | 0.002    | ~0.51 m/s² coast-down             | Speed decrease per frame                |
| `width`        | 25       | ~1.8m                             | Car body width                          |
| `height`       | 63       | ~4.5m                             | Car body height                         |
| `physicsModel` | `arcade` | —                                 | `'arcade'` (legacy) or `'realistic'`    |
| reverse limit  | 1.62     | ~25 km/h                          | `maxSpeed / 2` backward                 |
| net accel      | 0.008    | ~2.06 m/s² while pressing forward | `acceleration - friction` (arcade only) |

> **What do I need to change to feel realistic physics?** Just flip
> `physicsModel` to `'realistic'` — no other numeric field needs to change.
> `maxSpeed`/`acceleration`/`friction`/`width`/`height` already represent
> realistic real-world scale (see the Speed Reference Table below), and
> `REALISTIC_STEER_RATE`/`REALISTIC_BRAKE_FORCE_RATIO`/
> `REALISTIC_ENGINE_TAPER_EXPONENT` (`ts/car/config.ts`) are pre-tuned against
> those same defaults. World-mode training (`html/simulator.html`, no
> `?mode=simple`) auto-selects `'realistic'` for a fresh brain in the
> Training-Init modal, since real OSM road scale benefits most from it; simple
> mode (`?mode=simple`) keeps `'arcade'` since its fixed legacy road width
> was tuned for the original constant-rate feel. See
> [Simulators](Simulators.md#training-init-modal).

### Speed Reference Table

At `WORLD_PIXELS_PER_METER = 14` and 60 FPS:

| Road/use case       | km/h | m/s  | px/frame | Notes                    |
| ------------------- | ---- | ---- | -------- | ------------------------ |
| Parking / crawling  | 5    | 1.39 | 0.32     | Very slow maneuvering    |
| School zone         | 20   | 5.56 | 1.30     | Slow urban traffic       |
| Residential         | 30   | 8.33 | 1.94     | Calm neighborhood speed  |
| City default        | 50   | 13.9 | 3.24     | Current default maxSpeed |
| Fast urban arterial | 70   | 19.4 | 4.54     | Feels quick on city maps |
| Highway             | 90   | 25.0 | 5.83     | Fast road                |
| Motorway            | 100  | 27.8 | 6.48     | Highway default option   |
| Fast motorway       | 130  | 36.1 | 8.43     | Very fast in-game        |

Useful inverse checks:

| px/frame | Approx km/h |
| -------- | ----------- |
| 1        | 15.4        |
| 2        | 30.9        |
| 3.24     | 50.0        |
| 5        | 77.1        |
| 8        | 123.4       |

### Acceleration & Friction Reference

Use these formulas when tuning:

```
realAccelerationMps2 = pxPerFrame2 * 60² / WORLD_PIXELS_PER_METER
pxPerFrame2 = realAccelerationMps2 * WORLD_PIXELS_PER_METER / 60²
```

| Real behavior        | m/s² | px/frame² |
| -------------------- | ---- | --------- |
| Gentle coasting drag | 0.5  | 0.0019    |
| Default friction     | 0.51 | 0.0020    |
| Smooth acceleration  | 1.5  | 0.0058    |
| Default acceleration | 2.57 | 0.0100    |
| Strong acceleration  | 4.0  | 0.0156    |
| Hard braking         | 8.0  | 0.0311    |

The current controls use the same `acceleration` value for forward and reverse.
There is no separate brake force yet, so pressing reverse while moving forward
slows the car by roughly `acceleration + friction` per frame until speed crosses
zero.

---

## Collision Detection

### Polygon Generation (`#createPolygon`)

The car's collision boundary is a rotated rectangle computed each frame:

```typescript
#createPolygon(): Point[] {
  const radius = Math.hypot(this.width, this.height) / 2;
  const alpha = Math.atan2(this.width, this.height);

  return [
    new Point(                                          // Top-right corner
      this.x - Math.sin(this.angle - alpha) * radius,
      this.y - Math.cos(this.angle - alpha) * radius
    ),
    new Point(                                          // Top-left corner
      this.x - Math.sin(this.angle + alpha) * radius,
      this.y - Math.cos(this.angle + alpha) * radius
    ),
    new Point(                                          // Bottom-left corner
      this.x - Math.sin(Math.PI + this.angle - alpha) * radius,
      this.y - Math.cos(Math.PI + this.angle - alpha) * radius
    ),
    new Point(                                          // Bottom-right corner
      this.x - Math.sin(Math.PI + this.angle + alpha) * radius,
      this.y - Math.cos(Math.PI + this.angle + alpha) * radius
    ),
  ];
}
```

This creates a tight-fitting rotated bounding box (4 vertices) that follows the car's heading angle.

### Damage Assessment (`#assessDamage`)

Every frame, the car's polygon is tested against obstacle polygons:

1. **Road borders** — Segments forming road edges (passed as `[Point, Point]` pairs)
2. **Buildings** — Polygon bases (when in world mode)
3. **Other cars** — Traffic car polygon boundaries

> **Parking lanes extend the road border.** A segment tagged with parking
> (`parkingLeft` / `parkingRight`, from OSM or the editor panel) has its road
> envelope widened by one `PARKING_LANE_WIDTH_PX` on each parking side (and
> shifted via the `Envelope` `lateralOffset` for one-sided parking), so the
> collision border sits **after** the parking lane. Training cars can therefore
> drive into / across a parking lane without the sensor detecting a border until
> beyond it. See [WorldEditor](WorldEditor.md) and `getSegmentEnvelopeGeometry`.

Uses `polysIntersect(carPolygon, obstacle)` which checks pairs of edges for intersection using the parametric line-line intersection formula. Two optimizations keep this cheap at large populations:

- **AABB broad phase.** `#assessDamage` first computes the car's axis-aligned bounding box and each obstacle's box, and skips the full edge-edge test whenever the boxes are disjoint. The shared narrow phase feeds every segment within _sensor_ range (far larger than the car body), so most candidates cannot possibly touch the car — the box test rejects them in a few comparisons.
- **Allocation-free intersection.** `polysIntersect` calls `getIntersectionOffset` (returns a number, not an object) since it only needs a yes/no, and skips the duplicate closing edge of 2-point border "polygons" (whose `p2→p1` edge is the same segment as `p1→p2`).

If any intersection found: `damaged = true`, car stops updating its position.

> **Range-scoped borders (world mode).** A car is only handed the road borders
> within its reach, not the whole map. The simulator's `updateWorldCars` does a
> broad-phase [Spatial Hash Grid](Math.md#spatial-hash-grid-tsmathspatialgridts)
> query (radius derived from `sensor.rayLength`) followed by an exact per-car
> narrow-phase distance filter, so both damage detection and sensing operate on
> just the handful of relevant segments. See the [Simulators](Simulators.md) doc.

### Collision Response (`handleCollisionWithRoadBorders`)

Located in `ts/simulator/training/modes/borderCollision.ts`. An alternative to the default "stop on damage" behavior — bumps the car back the way it came and clears the damaged flag so it can keep driving:

```typescript
function handleCollisionWithRoadBorders(
  car: Car,
  _bordersToCheck: Segment[],
): void {
  const pushDistance = Math.hypot(car.width, car.height) / 2;

  // Determine the actual movement direction from the car's controls.
  // The physics engine moves the car by:
  //   x -= sin(angle)*speed, y -= cos(angle)*speed  (forward)
  // The opposite of forward movement is (sin, cos).
  // When reversing, the speed is negative so the actual movement flips,
  // and the bump-back direction flips accordingly.
  const reversing = car.controls.reverse;
  if (reversing) {
    // Car was moving in reverse (rear hit the wall) — bump forward.
    car.x -= Math.sin(car.angle) * pushDistance;
    car.y -= Math.cos(car.angle) * pushDistance;
  } else {
    // Car was moving forward (front hit the wall) — bump backward.
    car.x += Math.sin(car.angle) * pushDistance;
    car.y += Math.cos(car.angle) * pushDistance;
  }

  // Stop the car so it doesn't immediately re-collide.
  car.speed = 0;

  // Angle correction prevents the car from re-entering the wall immediately.
  car.angle += COLLISION_ANGLE_CORRECTION;

  // Clear damaged flag so the car can keep driving.
  car.damaged = false;
}
```

The bump direction depends on travel direction:

- **Forward** (the front of the car hit the wall): push back — `x += sin(angle), y += cos(angle)`
- **Reverse** (the rear hit the wall): push forward — `x -= sin(angle), y -= cos(angle)`

The `pushDistance` is half the car's diagonal (`hypot(width, height) / 2`), so the center moves clear of the wall. The `COLLISION_ANGLE_CORRECTION` constant (from `ts/car/config.ts`) rotates the car slightly to prevent it from immediately re-entering the collision.

This enables "bouncing off walls" behavior instead of instant death on collision.

---

## Sensor System (`ts/car/sensors/sensor.ts`)

### Class Structure

```typescript
interface SensorReading {
  distance: number; // 0.0 = touching, 1.0 = at ray end (max length)
  state: number; // How blocking: 0=safe, 0.5=caution, 1=stop
  type: 'border' | 'car' | 'trafficControl' | 'none'; // What the ray hit
  x: number; // Intersection world X
  y: number; // Intersection world Y
}

class Sensor {
  rayCount: number; // Number of sensor rays (default: 5)
  rayLength: number; // Maximum detection distance (default: 150)
  raySpread: number; // Angular spread of rays (default: π/2 = 90°)
  rayOffset: number; // Rotational offset of sensor array (default: 0)
  stateAware: boolean; // Whether the sensor detects traffic-light state (default: false)
  sensorReadings: (SensorReading | null)[]; // Unified per-ray result (obstacle or traffic), stateAware only

  rays: Point[][]; // Array of [startPoint, endPoint] pairs
  readings: (IntersectionPoint | null)[]; // Closest hit per ray, or null (legacy)
}
```

### Ray Casting (`#castRays`)

Generates `rayCount` rays spread evenly across the `raySpread` angle.
Takes the car's current center position and heading angle:

```typescript
this.#castRays(x: number, y: number, angle: number): void {
  for (let i = 0; i < this.rayCount; i++) {
    const rayAngle =
      lerp(
        this.raySpread / 2,
        -this.raySpread / 2,
        this.rayCount === 1 ? 0.5 : i / (this.rayCount - 1),
      ) +
      angle +
      this.rayOffset;

    const start = new Point(x, y);
    const end = new Point(
      x - Math.sin(rayAngle) * this.rayLength,
      y - Math.cos(rayAngle) * this.rayLength,
    );
    this.rays[i] = [start, end];
  }
}
```

- Rays emanate from the provided center position
- Spread evenly from `+raySpread/2` to `-raySpread/2` relative to heading
- `rayOffset` rotates the entire sensor array (useful for asymmetric sensing)
- Default config: 5 rays spanning 90° ahead of the car
- Sensor no longer holds a reference to its parent Car — position data is passed in each frame

### Reading Detection (`#getReading`)

For each ray, test intersection against all nearby obstacle polygons:

```
minOffset = Infinity
For each obstacle polygon segment:
  offset = getIntersectionOffset(rayStart, rayEnd, segStart, segEnd)
  if (offset >= 0 and offset < minOffset):
    minOffset = offset

if (minOffset === Infinity): return null   // clear path
else: return { x, y, offset } built once via lerp at minOffset
```

The loop is a single allocation-free pass: it tracks only the closest offset
(using `getIntersectionOffset`, no per-segment object) and constructs the
intersection point **once** for the winning ray. The old version collected every
hit into an array and post-processed with `map`/`Math.min(...)`/`find`, which
allocated per ray per car per frame.

- `offset = 0.0` means the obstacle is touching the car
- `offset = 1.0` means the obstacle is at maximum ray length
- `null` means nothing was detected (clear path)

### Default Sensor Configuration

| Parameter    | Default Value | Description                                                                                                                                                                                                                                                                            |
| ------------ | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rayCount`   | 5             | Number of rays in the sensor array                                                                                                                                                                                                                                                     |
| `rayLength`  | 150           | Maximum detection distance (pixels)                                                                                                                                                                                                                                                    |
| `raySpread`  | π/2 (90°)     | Total angular coverage of the sensor array                                                                                                                                                                                                                                             |
| `rayOffset`  | 0             | Rotation offset (0 = centered on car heading)                                                                                                                                                                                                                                          |
| `stateAware` | false         | When true, each ray produces two brain inputs: `[1-distance, state]` where state encodes how blocking the nearest obstacle is (0=safe, 0.5=caution, 1=stop). Settable from the training UI via the "State Aware" checkbox (init modal + live panel); defaults to off (legacy behavior) |

### Traffic-Light Perception

When `stateAware` is `true`, `Sensor.update(x, y, angle, polygons, trafficControls?)` performs an extra per-ray pass over the supplied `SensorTrafficControl[]` (polygons + live light state). For each ray:

1. Find the closest traffic-control polygon intersection.
2. If that intersection's offset is **less** than the road-border hit offset (i.e. the light sits in front of the wall), the ray "sees" that light's state.
3. The combined reading is stored in `sensorReadings[i]` as a `SensorReading` with `type='trafficControl'` and `state` encoded (green/off/absent→0, yellow→0.5, red→1). If no traffic light is visible the reading falls back to the road-border type with `state=0`.

The traffic-control set is built per frame by the simulator via `buildTrafficControls(world)` (into a `TrafficControlGrid`) and `queryTrafficControlsNearCar(grid, car)` — mirroring `queryBordersNearCar` (sensor reach + body margin). The grid uses 150px cells and is rebuilt only when world markings change; light state is read live at query time through a `getState` closure, so a state change takes effect on the next query without a rebuild.

`Sensor.draw()` renders a single ray from the car to the nearest obstacle at `(sr.x, sr.y)`, colored by `sr.type` (yellow for border, red for car, colored by state for traffic control) with a dot at the endpoint. No continuation ray is drawn past the nearest hit — the brain only sees the closest obstacle. See [Sensor Visualization](#sensor-visualization) for the full per-ray rules.

> Lights advance in `World.update()` (`TrafficManager.step()`), which each simulator calls once per simulation step before the cars update, so perception reads the current step's light state.

### Sensor Rendering (SensorRenderer)

Rendering of sensor rays is handled by `SensorRenderer` (`ts/rendering/sensorRenderer.ts`), extracted from the `Sensor` class to keep domain logic free of Canvas 2D dependencies. `SensorRenderer` does **not** import `Sensor`: it draws a plain `SensorDrawData` (`{ stateAware, rays, readings, sensorReadings }`, exported from the renderer module). `Sensor.toDrawData()` builds that shape, `Sensor.draw(ctx)` delegates to `SensorRenderer.draw(ctx, this.toDrawData())`, and `Car.toDrawData()` puts the same plain data on `CarDrawData.sensor` — so the rendering layer has no dependency on the car domain. The public `Sensor.draw(ctx)` API is unchanged.

### Sensor Visualization

When `drawSensor` is true, rays are rendered on the canvas. The per-ray rules depend on whether a road-border hit and/or a traffic-light detection exists:

| Scenario                | Ray line                        | Endpoint dot                                                |
| ----------------------- | ------------------------------- | ----------------------------------------------------------- |
| `type='border'`         | Yellow from car → wall          | Yellow dot (r=3) at wall                                    |
| `type='car'`            | Red from car → other car        | Red dot (r=3) at car                                        |
| `type='trafficControl'` | Colored\* from car → light      | Colored dot (r=4, white 1.5px border) at light intersection |
| No hit (`type='none'`)  | Faint yellow full-length (α0.2) | None                                                        |

\* Color matches the traffic-light state: `#0F0` (state ≤ 0.25), `#FF0` (0.25 < state < 0.9), `#F00` (state ≥ 0.9).

The traffic intersection point is computed inside `#getReadings()` via `lerp()` and stored in a `SensorReading` (`{ distance, state, type, x, y }`), so the dot lands exactly on the light polygon — never offset from a wall.

---

## AI Integration

Brain evaluation is handled through `CarBrainAdapter`, the sole bridge between
the Car layer and the NeuralNetwork layer:

```typescript
// In Car.update(), after sensor.update():
const reading = CarBrainAdapter.getReading(this); // builds input array
CarBrainAdapter.feedForward(this, reading);
// Car's internal controls are updated by the adapter
```

**What the adapter does**:

1. Reads `sensor.sensorReadings` (when `stateAware`) or `sensor.readings` (legacy), inverts distances (`1 - distance`)
2. If `sensor.stateAware`, interleaves the `state` value from each `SensorReading` between the distance inputs and appends normalized speed; otherwise appends speed only
3. Calls `NeuralNetwork.feedForward(inputs, brain)`
4. Maps binary outputs to `controls.forward/left/right/reverse`

**Input normalization**: Sensor readings are inverted (`1 - offset`) so that:

- `1.0` = obstacle touching the car (maximum danger)
- `0.0` = no obstacle detected (ray missed entirely)
- Intermediate values represent proximity (closer = higher)

**Speed input**: Normalized to `[0, 1]` range using `speed / maxSpeed`.

**Network topology**: Input layer size is `CarBrainAdapter.inputLayerSize(rayCount, stateAware)` — `rayCount*2 + 1` for state-aware cars (distance + state per ray, plus speed), else the legacy `rayCount + 1`. With default 5 rays that yields 6 inputs (legacy) or 11 inputs (state-aware) → 4 outputs. Default architecture: `[6, 6, 4]` (legacy) / `[11, 6, 4]` (state-aware). `brainsCompatible()` in `poolManager.ts` rejects brain swaps across the two input sizes automatically.

**Opaque brain type**: `Car.brain` is typed as `unknown` (aliased `Brain`). No layer-2 code imports `NeuralNetwork` directly. Consumers that need the network API (e.g., pool manager, visualizer) use `as NeuralNetwork` casts internally.

---

## Serialization

### `Car.toInfo(): CarInfo`

Captures the full car configuration:

```typescript
toInfo(): CarInfo {
  return {
    maxSpeed: this.maxSpeed,
    acceleration: this.acceleration,
    friction: this.friction,
    width: this.width,
    height: this.height,
    hiddenLayers: this.hiddenLayers,
    physicsModel: this.physicsModel,
    sensor: {
      rayCount: this.sensor.rayCount,
      rayLength: this.sensor.rayLength,
      raySpread: this.sensor.raySpread,
      rayOffset: this.sensor.rayOffset,
      stateAware: this.sensor.stateAware,
    },
    brain: this.brain ? CarBrainAdapter.serialize(this.brain) : undefined,
  };
}
```

### `Car.fromInfo(opts, info?)` (preferred)

Factory method that creates a `Car` from initial options and optional persisted
info — an explicit, deterministic path for car rehydration:

```typescript
const car = Car.fromInfo({ x: 100, y: 200, controlType: 'AI' }, savedInfo);
```

### `Car.load(info: CarInfo)` (legacy)

Applies a `CarInfo` to an existing car instance (kept for backward compatibility):

1. Physics params (maxSpeed, acceleration, friction) are applied directly
2. Size (width, height) override car dimensions if present
3. Sensor config is applied to the sensor instance
4. `physicsModel` is applied directly (defaults to `'arcade'` when absent, so legacy `.car` files without the field are unaffected)
5. Brain is deserialized via `CarBrainAdapter.deserialize(info.brain, this)` (or undefined if no brain)
6. If `hiddenLayers` changed or `rayCount` changed, the brain architecture must be rebuilt

### File Format (`.car` files)

Plain JSON matching the `CarInfo` interface:

```json
{
  "maxSpeed": 3.24,
  "acceleration": 0.01,
  "friction": 0.002,
  "width": 25,
  "height": 63,
  "hiddenLayers": [6],
  "physicsModel": "arcade",
  "sensor": {
    "rayCount": 5,
    "rayLength": 150,
    "raySpread": 1.5707963267948966,
    "rayOffset": 0,
    "stateAware": false
  },
  "brain": {
    "levels": [
      {
        "inputs": [0, 0, 0, 0, 0, 0],
        "outputs": [1, 0, 1, 0, 0, 1],
        "biases": [-0.23, 0.45, -0.67, 0.12, -0.89, 0.34],
        "weights": [[...], ...]
      },
      ...
    ]
  }
}
```

Legacy format (`let carInfo = {...};`) is also supported for backward compatibility.

---

## Rendering

### Car Drawing (`draw`)

Cars are drawn either as a textured sprite (mask) or a flat colored polygon,
controlled by `CarDrawOptions`:

```typescript
draw(ctx, options: CarDrawOptions = {}): void {
  const { showSensor, showMask = true, colorOverride, alpha, showName } = options;

  // 1. Sensor rays (best car only, when enabled)
  if (this.sensor && showSensor) this.sensor.draw(ctx);

  if (showMask) {
    // 2a. Textured sprite: a cached, pre-composited color-tinted car image.
    //     Undamaged cars use Car.#getSprite(color, w, h) → single drawImage.
    //     Damaged cars (or before the image loads) fall back to the raw image.
    const sprite = this.damaged ? null : Car.#getSprite(this.color, w, h);
    ctx.drawImage(sprite ?? this.image, -w / 2, -h / 2, w, h);
  } else {
    // 2b. Flat polygon fill (cheap path; gray if damaged)
    ctx.fillStyle = this.damaged ? 'gray' : (colorOverride ?? this.color);
    // ...trace this.polygon and fill...
  }

  // 3. Optional #N rank label
}
```

**Cached sprite masks.** Building the tinted car sprite (fill +
`destination-atop` + `multiply`) is done **once** per `${color}|${width}|${height}`
key and stored in a static `Car.#spriteCache`, shared across all cars. Per-frame
mask drawing is therefore a single `drawImage`, which is what makes masks
affordable for thousands of cars (see the `drawMasks` threshold in
[Simulators](Simulators.md)).

### Pool Car Rendering (via `simulatorCarDrawPlan.ts` + `rendering/simulatorCars.ts`)

The simulator draws cars in layers for visual clarity:

1. **Regular AI cars** — 20% alpha, no sensors, no name labels
2. **Previous pool cars** — full alpha, deep-sky-blue mask, name labels
3. **Current pool cars** — full alpha, gold mask, name labels, sensors on best only
4. **KEYS car** — full alpha, own color, always visible

Each pool car gets a `#N` name label drawn at its world-space center (white text with black shadow for readability).

---

## Fitness & Training Integration

### Fitness Calculation

Fitness is evaluated externally by the simulator via callback:

- **Simple mode**: `fitness = startY - car.y` (how far upward from start)
- **World mode**: `fitness = car.fitness`, the total distance travelled
  (`car.fitness += car.speed` each frame). Idle freezing is measured as distance
  from the best (highest-fitness) car.

### Pool Selection

Each frame, `TrainingSession.updateBestCarAndPool()` sorts all alive AI cars by fitness and maintains a rolling `bestPool[]` of the top K performers. When a generation ends:

```typescript
const topPool = getTopCarInfoPool(cars, evaluateFitness, poolSize);
// topPool contains CarInfo objects (with brain) for the top K cars
```

This pool becomes the breeding stock for the next generation.

---

## Reference notes

Detailed notes that used to live in `AGENTS.md`. `AGENTS.md` keeps the rule each one supports as one line; the reasoning, the names and the history are here.

### Layer isolation

Car must never import NeuralNetwork, audio, or explode. Bridge through `CarBrainAdapter` and `CarCallbacks`.

### Sensor decoupled

Sensor holds no Car reference — receives `(x, y, angle, polygons)` via `update()`.

### Physics stateless

`CarPhysics.update(carState, controlsState)` mutates state but knows nothing of Car or control subtypes.

### Audio via callbacks

RaceSimulator injects `SoundEngine`/`explode` through `car.setCallbacks({onDamaged, onEngineUpdate})` instead of Car owning a sound engine.

### Renderer decoupled

`CarRenderer.draw(ctx, data, options)` receives `CarDrawData` (plain shape with polygon/color/sensor draw data) instead of a `Car` instance. `Car` has `toDrawData(): CarDrawData` to bridge the gap. No circular coupling between car and renderer.

### Sensor renderer consumes plain data

`ts/rendering/sensorRenderer.ts` must NOT import `Sensor` (or anything from `car/`). It defines and draws `SensorDrawData` (`{ stateAware, rays, readings, sensorReadings }`); `Sensor.toDrawData()` builds that shape and `CarDrawData.sensor` carries it (a fresh plain object per call — never the live `Sensor` instance).

### Config constants centralised

`ts/car/config.ts` holds `NN_OUTPUT_COUNT` (4), `DEFAULT_HIDDEN_LAYERS` ([6]), and `DEFAULT_CAR_CONFIG`. Magic numbers in sensor/physics files use named constants (e.g. `TRAFFIC_STATE_RED_THRESHOLD`, `BASIC_RAY_DOT_RADIUS`).

### `Car.update()` decomposed

Steering, physics, brain inference, and engine-sync are split into `#applySteering()`, `this.physics.update()`, `#processBrain(polygons, trafficControls, otherCars)`, and `#syncEngine()` — no constructor calls `this.update()`.

### Brain desync guard in `load()`

After deserialization, `Car.load()` checks `brainsCompatible(brain, rayCount, stateAware)` and clears the brain if dimensions don't match the current sensor config.

### Traffic-light perception

`TrafficControlGrid` (`ts/math/trafficControlGrid.ts`) indexes `Light` polygons (150px cells, mirrors `SpatialHashGrid`); rebuilt only when world markings change, light _state_ read live at query time via a `getState` closure. `ts/simulation/trafficControlUtils.ts` exposes `buildTrafficControls(world)` + `queryTrafficControlsNearCar(grid, car)`.

### Unified state-aware sensor

`Sensor.stateAware: boolean` replaces the old `sophistication` enum. When `stateAware=true`, each ray produces two brain inputs: `[1-distance, state]` where state encodes how blocking the nearest obstacle is (0=clear, 0.5=caution, 1=stop). Legacy mode (`stateAware=false`) uses `[1-distance]` per ray. Total input layer: `stateAware ? rayCount*2+1 : rayCount+1` (the +1 is self-speed). `brainsCompatible()` validates layer dimensions to reject cross-mode swaps.

### Car angle

0 = facing up, positive = clockwise. **Sensor readings** are `1 - offset` before feeding to network.

### Traffic-aware sensors

`Sensor.update()` and `Car.update()` take an optional `trafficControls` second param; only cars with `sensor.stateAware === true` consume it. Traffic-state encoding (`encodeTrafficState` in `ts/car/sensors/sensor.ts`): red=1, yellow=0.5, green/off/absent=0 — how blocking the control is. Lights advance in `World.update()` (→ `TrafficManager.step()`), which every host calls once per simulation step BEFORE the cars update, so perception reads the current step's state. The flag is exposed in the UI via the "State Aware" checkbox in the training init modal (`#tiCarStateAware`) and the live training panel (`#carStateAware`); both default to off (legacy behavior).

### Traffic-state ray rendering

`Sensor.draw()` renders a single ray from the car to the nearest obstacle `(sr.x, sr.y)`, colored by `sr.type` (yellow for border, red for car, colored by state for traffic control) with a dot at the endpoint. Traffic-control rays use a larger dot (r=4, white 1.5px border). No continuation ray is drawn past the nearest hit — the brain only sees the closest obstacle. See `docs/Physics.md#sensor-visualization`.

### Controls frozen flag

`Controls.frozen: boolean` (default `false`) stops the `document` keydown/keyup listeners from writing the _effective_ `forward/left/right/reverse` controls when `true`, but the listeners still update the raw human key holds exposed by `Controls.humanControls`. Used by `Car.setAutopilot(true)` so the brain drives the effective controls while DAgger can still read the human's live corrections. Disengaging autopilot resets all controls to `false` so the car stops immediately. Existing KEYS cars are unaffected (frozen defaults to `false`).
