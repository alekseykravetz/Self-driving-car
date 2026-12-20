# Control Systems

The project supports multiple input methods for controlling cars. All control systems provide the same interface: boolean flags for `forward`, `left`, `right`, and `reverse`.

---

## Keyboard & Gesture Shortcuts (Quick Reference)

### Viewport Navigation (all pages)

| Input                        | Action              |
| ---------------------------- | ------------------- |
| Middle-click drag            | Pan viewport        |
| Scroll wheel                 | Zoom in/out (mouse) |
| Two-finger scroll (trackpad) | Pan viewport        |
| Pinch gesture (trackpad)     | Zoom in/out         |
| Ctrl + scroll wheel          | Zoom in/out         |

### Car Driving (Race / Simulator — KEYS mode)

| Key                | Action               |
| ------------------ | -------------------- |
| `ArrowUp` / `W`    | Accelerate (forward) |
| `ArrowDown` / `S`  | Brake / Reverse      |
| `ArrowLeft` / `A`  | Steer left           |
| `ArrowRight` / `D` | Steer right          |

### Graph Editor (World Editor page)

| Key        | Action                                                                   |
| ---------- | ------------------------------------------------------------------------ |
| `G`        | Switch to the **Graph** editor (draw roads)                              |
| `I`        | Switch to the **Inspect** tool (view/edit segment metadata)              |
| `S`        | Mark hovered point as path **start**                                     |
| `E`        | Mark hovered point as path **end**                                       |
| `C`        | Clear computed shortest path (also clears start/end)                     |
| `O` (hold) | Enable **one-way** mode while held; next segment created will be one-way |

### Live Traffic Jam (Traffic page)

| Key        | Action                                                                                           |
| ---------- | ------------------------------------------------------------------------------------------------ |
| `R` (hold) | Flip the spawn heading 180° while held (preview + next spawn)                                    |
| `G`        | Toggle global green wave — force all traffic lights green, press again to restore normal cycling |

### Training Simulator (world mode)

| Key | Action                                                                                           |
| --- | ------------------------------------------------------------------------------------------------ |
| `G` | Toggle global green wave — force all traffic lights green, press again to restore normal cycling |

### Human Backpropagation Training (`html/human-training.html`)

| Key | Action                                                                                                           |
| --- | ---------------------------------------------------------------------------------------------------------------- |
| `L` | Toggle learning on/off (latch-only — state persists after key release)                                           |
| `P` | Toggle autopilot (brain drives). Press a drive key to correct it (DAgger) — the correction also trains the brain |
| `G` | Toggle global green wave — force all traffic lights green (world mode)                                           |

---

## Shortcuts Toolbar (`<shortcuts-toolbar>`)

A shared floating toolbar (`ts/ui/molecules/shortcutsToolbar.ts`, tag
`<shortcuts-toolbar>`) visualizes the keyboard shortcuts available on the current
page. It sits inside the `#simulatorToolbar` flex container next to the other
toolbar panels and is reused by the **World Editor**, **Live Traffic Jam**, and
**Training Simulator** pages — each page calls `setShortcuts(defs)` with only the
shortcuts it actually uses.

Each indicator is one of two kinds:

- **Momentary** (`S` / `E` / `C`, driving keys, `Ctrl`) — a one-shot or held key.
  Display-only: it flashes / lights when the key fires. Driving keys and `Ctrl`
  are flagged `display: true`, so the toolbar lights them itself from the
  physical keys; behavior stays in `Controls` / `Viewport`.
- **Toggle** (`O` one-way, `R` reverse heading) — a sticky mode key. **Click** the
  indicator to latch the mode on permanently (click again to release). The
  effective state is `latched OR key-held`, so you can still hold the physical
  key for a momentary effect while unlatched.

Component API:

| Method                  | Purpose                                               |
| ----------------------- | ----------------------------------------------------- |
| `setShortcuts(defs)`    | Render the indicators (grouped, in declaration order) |
| `flash(id)`             | Briefly highlight an indicator (one-shot action)      |
| `setActive(id, active)` | Set the lit state of an indicator                     |
| `setClickListener(fn)`  | Called with the indicator id when a toggle is clicked |

The owner (e.g. `GraphEditor`, `TrafficSimulator`) keeps the behavior and the
latch state, driving the indicator via `flash` / `setActive` and reacting to
clicks via `setClickListener`.

---

## Touch Gestures (`ts/input/pointerGestures.ts`)

`PointerGestures` is a shared Pointer Events recognizer attached to interactive
canvases (viewport, world editors, mini-maps). It ignores `mouse` pointers so
desktop input keeps its existing `mousedown`/`wheel` path, and turns
`touch`/`pen` pointers into high-level callbacks:

| Callback               | Fired by                                                       |
| ---------------------- | -------------------------------------------------------------- |
| `onDragStart/Move/End` | One-finger drag (begins once movement passes tolerance)        |
| `onTap`                | One-finger tap (no movement, short hold)                       |
| `onPinch`              | Two-finger pinch (`scale` + focal midpoint)                    |
| `onTwoFingerPan`       | Two-finger drag (canvas-px delta)                              |
| `onSecondaryTap`       | Long-press (500 ms) or two-finger tap — right-click equivalent |

Single-finger recognition is **deferred**: a stationary touch resolves to a tap
(or long-press if held), and only crosses into a drag after moving past the
tolerance — cleanly separating "tap to place", "drag to move", and "long-press
to delete". `singleFingerDisabled()` lets a consumer suppress single-finger
gestures so they flow elsewhere (the viewport uses this in `two-finger-only`
mode while a world-editor tool is active). See [Viewport.md](Viewport.md) for
the per-surface gesture routing and [WorldEditor.md](WorldEditor.md) for the
editor touch mapping.

### Canvas-buffer coordinate mapping

`#point(e)` (an instance method — it needs the canvas reference) maps a pointer
event to **drawing-buffer** coordinates rather than using `offsetX/offsetY`
directly. `offsetX/offsetY` are CSS pixels relative to the element, but the
canvas draws in `canvas.width/height` units. On mobile (e.g. Android Chrome) the
collapsing URL bar changes the canvas's CSS-rendered height while the buffer
resolution lags, so `offsetY` stops mapping 1:1 and touches land at the wrong Y.
`#point` scales `clientX/clientY - rect` by `buffer / rect` size
(`getBoundingClientRect`) to stay correct under any CSS scaling, falling back to
`offsetX/offsetY` when `getBoundingClientRect` is unavailable (e.g. unit-test
mocks).

### Ghost-point prevention

`#handleDown` calls `e.preventDefault()` on a cancelable touch `pointerdown` so
the browser does **not** also fire the compatibility mouse events
(`mousedown`/`mouseup`). Without this, the editors' raw mouse listeners would
re-process the same touch at unscaled `offsetX/offsetY` coordinates, dropping a
duplicate "ghost" point next to the intended one.

Note: this is distinct from the race-only `PhoneControls` below, which reads
device tilt + tap for driving, not map navigation.

---

## Control Interface

Every control system implements `ControlSource`
(`ts/car/controls/controlSource.ts`), which is all `Car` knows about how it is
driven:

```typescript
interface ControlSource {
  forward: boolean; // Accelerate
  reverse: boolean; // Decelerate / reverse
  left: boolean; // Steer left
  right: boolean; // Steer right
  /** Tilt in radians, or null when this source steers with left / right. */
  analogSteering(): number | null;
}
```

The `Car` class reads the source once per step. A car built from a
`controlType` gets the built-in `Controls` (keyboard, brain or dummy), whose
`analogSteering()` is `null`. `PhoneControls` returns its tilt (and `null`
while the phone is level, so it does not steer); `CameraControls` always
returns its tilt. The race page builds those two and assigns one to
`car.controls` — `car.ts` imports neither, so no other page loads the webcam
marker detector (`tests/unit/car/controls/controlSource.test.ts` checks who
imports them). The brain writes only to the built-in `Controls`, the one
source with `frozen` and `humanControls`.

---

## Keyboard Controls (`ts/car/controls/controls.ts`)

### Class Structure

```typescript
enum ControlType {
  KEYS = 'KEYS',
  DUMMY = 'DUMMY',
  AI = 'AI',
}

class Controls {
  forward: boolean;
  left: boolean;
  right: boolean;
  reverse: boolean;
  frozen: boolean; // When true, keydown/keyup listeners are no-op

  constructor(type: ControlType);
}
```

### Modes

#### KEYS Mode — Human keyboard input

Registers `keydown` and `keyup` event listeners on `document`. The listeners
**always** update a set of raw human-key holds (exposed via the `humanControls`
getter). When `frozen` is `false` they also mirror those holds into the
_effective_ `forward`/`left`/`right`/`reverse` flags that physics reads. When
`frozen` is `true` — set by `Car.setAutopilot(true)` in Human Backpropagation
mode — the effective flags are left to the brain, but `humanControls` keeps
tracking the human's keys so DAgger corrections can override and train the brain.

```typescript
document.addEventListener('keydown', (e) => {
  switch (e.key) {
    case 'ArrowUp':
    case 'w':
    case 'W':
      this.forward = true;
      break;
    case 'ArrowLeft':
    case 'a':
    case 'A':
      this.left = true;
      break;
    case 'ArrowRight':
    case 'd':
    case 'D':
      this.right = true;
      break;
    case 'ArrowDown':
    case 's':
    case 'S':
      this.reverse = true;
      break;
  }
});

document.addEventListener('keyup', (e) => {
  // Same keys → set flag to false
});
```

Both arrow keys and WASD are supported simultaneously.

#### DUMMY Mode — Traffic cars

```typescript
// In constructor:
this.forward = true; // Permanently set
```

DUMMY cars drive straight ahead at constant speed. No event listeners are registered. They serve as obstacles for the AI to learn to avoid.

#### AI Mode — Neural network control

No event listeners registered. The `forward`/`left`/`right`/`reverse` flags are set externally by the neural network output each frame (see Physics.md → AI Integration).

---

## Phone Controls (`ts/car/controls/phoneControls.ts`)

### Purpose

Allows controlling the car by tilting a mobile device. The phone's accelerometer determines steering, and touch events control acceleration.

### Class Structure

```typescript
class PhoneControls {
  tilt: number; // Current tilt angle (radians)
  forward: number; // Forward throttle (0 or 1)
  reverse: number; // Reverse throttle (0 or 1)
  canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement);
}
```

### Tilt Detection (Steering)

Listens to `devicemotion` event for accelerometer data:

```typescript
window.addEventListener('devicemotion', (e) => {
  const gx = e.accelerationIncludingGravity.x;
  const gy = e.accelerationIncludingGravity.y;
  this.tilt = Math.atan2(gy, gx) - Math.PI / 2;
});
```

The tilt angle maps directly to the car's steering angle — tilting the phone left/right steers the car proportionally.

### Canvas Rotation (Immersive Feedback)

The entire game canvas rotates to match the phone's tilt for an immersive feel:

```typescript
const smoothingFactor = 0.4;
displayAngle = lerp(displayAngle, tilt, smoothingFactor);
canvas.style.transform = `rotate(${displayAngle}rad)`;
```

This creates the illusion that the road stays fixed while the phone (and car) rotate.

### Touch Controls (Acceleration)

```typescript
canvas.addEventListener('touchstart', () => {
  if (forward === 0) {
    forward = 1; // First tap: accelerate
    reverse = 0;
  } else {
    forward = 0; // Second tap: brake/reverse
    reverse = 1;
  }
});
```

Single tap toggles between forward and reverse. Simple one-finger interaction for mobile use.

### Integration with Car

`RaceSimulator` assigns the phone controls to the player's car once
(`myCar.controls = controls`). From then on the car reads `forward` /
`reverse` from them and steers by `analogSteering()` — the tilt scaled by the
turn rate each step — like any other `ControlSource`.

### Activation

Phone mode is activated via URL parameter: `/html/race?mode=phone`

---

## Camera Controls (`ts/car/controls/cameraControls.ts`)

### Purpose

Controls the car by detecting colored markers in the webcam feed. The player holds or moves physical colored markers (blue objects) in front of the camera.

### Architecture

```
┌──────────────────────────────────────────────┐
│ Webcam Video Stream                          │
│   → getUserMedia() captures camera feed      │
└──────────────┬───────────────────────────────┘
               │ drawImage(video) each frame
┌──────────────▼───────────────────────────────┐
│ Canvas Frame Buffer                          │
│   → getImageData() extracts pixel array      │
└──────────────┬───────────────────────────────┘
               │ pixel RGB analysis
┌──────────────▼───────────────────────────────┐
│ MarkerDetector                               │
│   → Finds blue pixels (R<100, G<100, B>150)  │
│   → K-means clustering (K=2)                 │
│   → Returns two marker center positions      │
└──────────────┬───────────────────────────────┘
               │ marker positions
┌──────────────▼───────────────────────────────┐
│ CameraControls                               │
│   → Converts marker positions to car inputs  │
│   → Left/right based on marker arrangement   │
│   → Forward based on marker distance         │
└──────────────────────────────────────────────┘
```

### Marker Detection (`ts/car/controls/markerDetector.ts`)

```typescript
class MarkerDetector {
  detect(imageData: ImageData): { markers: Point[]; debug: ImageData };
}
```

**Detection algorithm:**

1. Scan all pixels in the frame
2. Identify "blue" pixels where: R < 100 AND G < 100 AND B > 150
3. Collect all blue pixel positions
4. Run K-means clustering with K=2 to find two marker centers
5. Return the two cluster centroids as marker positions

**K-means clustering:**

- Initialize two centroids at random blue pixel positions
- Iterate: assign each blue pixel to nearest centroid, recompute centroids
- Converge after ~10 iterations
- Result: two marker center points

### Steering Logic

```typescript
// Two markers detected: compute angle between them
const markerAngle = Math.atan2(marker2.y - marker1.y, marker2.x - marker1.x);

// Map to car controls
controls.left = markerAngle > threshold;
controls.right = markerAngle < -threshold;
controls.forward = markerDistance < maxDistance;
```

The relative position and distance of the two markers controls the car.

### Activation

Camera mode is activated via URL parameter: `/html/race?mode=camera`

Requires user permission for webcam access (`navigator.mediaDevices.getUserMedia`).

---

## Control Mode Selection (Race)

The Race class selects the appropriate control system based on URL parameters:

```typescript
const params = new URLSearchParams(window.location.search);
const mode = params.get('mode');

switch (mode) {
  case 'phone':
    controls = null; // PhoneControls created separately
    break;
  case 'camera':
    controls = null; // CameraControls created separately
    break;
  default:
    controls = new Controls('KEYS'); // Standard keyboard
    break;
}
```

| URL Parameter  | Control System                      | Input Device  |
| -------------- | ----------------------------------- | ------------- |
| (none)         | `Controls('KEYS')`                  | Keyboard      |
| `?mode=phone`  | `PhoneControls`                     | Accelerometer |
| `?mode=camera` | `CameraControls` + `MarkerDetector` | Webcam        |

---

## Controls in Training (Simulator)

The simulator always creates one KEYS car alongside the AI population:

```typescript
// In getStartInfo callback, first car is KEYS type:
createCarsForTraining(1, 'KEYS', config, startInfo); // Player car
createCarsForTraining(count, 'AI', config, startInfo); // AI population
```

This allows the user to:

- Drive manually alongside AI cars
- Switch camera tracking to follow the KEYS car (toolbar **Keys** mode)
- In **Best** mode, step through the ranked best-pool with the prev/next picker
  (viewport, 3D camera, sensor rays, and network visualizer follow that car)
- Compare human vs AI performance in real-time

The KEYS car is never subject to genetic algorithm operations (selection, mutation, crossover) — it's purely for the human player.

---

## Reference notes

Detailed notes that used to live in `AGENTS.md`. `AGENTS.md` keeps the rule each one supports as one line; the reasoning, the names and the history are here.

### Centralised touch/pointer gestures

`PointerGestures` (`ts/input/pointerGestures.ts`) is the single recognizer for all canvas touch/pen input (viewport, world editors, mini-maps). Do NOT add raw `touchstart`/`touchmove` listeners (the only exception is `phoneControls.ts` race tilt-driving). It ignores `mouse` pointers so desktop stays on the pre-existing `mousedown`/`wheel` path. Single-finger recognition is deferred (tap vs drag vs 500 ms long-press); `onSecondaryTap` = long-press OR two-finger tap = right-click equivalent. Pointer coordinates are mapped to canvas-**buffer** units by the instance method `#point(e)` (scales `clientX/Y − rect` by `canvas.width/height ÷ rect` so mobile URL-bar CSS-vs-buffer scaling doesn't offset touches; falls back to `offsetX/Y` when `getBoundingClientRect` is unavailable). `#handleDown` calls `preventDefault()` on cancelable touch `pointerdown` to suppress the browser's compatibility mouse events, so the editors' raw mouse listeners don't re-process the same touch at unscaled coords and drop a duplicate ghost point. `Viewport` owns one/two-finger pan + focal-point pinch and a `setTouchPanMode('one-finger' | 'two-finger-only')` flag — the world editor sets `two-finger-only` (a drawing tool is always active) so single-finger draws/selects while two fingers pan/zoom; simulators stay `one-finger`. Editors reuse their mouse handlers via `createEditorGestures` (`ts/world/editors/editorPointerInput.ts`) — tap → left `mousedown`, single-finger drag → `mousemove` at the buffer-scaled point, long-press/two-finger tap → right `mousedown`; `MarkingEditor.handleTouchPrimary()` is the overridable place-hook (`LightEditor` intercepts taps on existing lights). Mini-map `enableInput()` + `setOnRecenter(p => viewport.recenterOn(p))` gives tap/drag-to-recenter and pinch-to-zoom on touch, PLUS raw desktop `mousedown`/`mousemove`/`mouseup` (click or click-drag) recenter listeners wired directly (since `PointerGestures` ignores mouse); `disableInput()` tears both down. `createWorldView` does this wiring (training/traffic/human-backprop/world-editor; the race page passes `miniMapRecenter: false`) and its `dispose()` undoes it. App-page canvases set `touch-action: none` (`styles/atoms/_base.css`) and the 5 app HTML pages use `user-scalable=no`. The landing-page Human Backpropagation card is hidden under `@media (max-width: 768px)` via `:has(a[href^='html/human-training.html'])`.
