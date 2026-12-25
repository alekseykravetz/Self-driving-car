# Neural Network & Neuroevolution

The AI brain system in `ts/neural-network/` implements a feedforward neural network trained via genetic algorithms (neuroevolution) or, in the Human Backpropagation mode, via straight-through-estimator backpropagation on a memory of the person's driving. The network makes binary decisions about car controls each frame.

---

## Network Architecture (`ts/neural-network/network.ts`)

### Level (Single Layer)

```typescript
class Level {
  inputs: number[]; // Values received from previous layer (or sensor data)
  outputs: number[]; // Computed activations (binary: 0 or 1)
  weights: number[][]; // weights[i][o] = connection strength input_i → output_o
  biases: number[]; // One bias per output neuron (threshold)

  constructor(inputCount: number, outputCount: number);
  static feedForward(givenInputs: number[], level: Level): number[];
  static randomize(level: Level): void;
}
```

**Initialization** (`randomize`):

- All weights set to random values in range `[-1, 1]`
- All biases set to random values in range `[-1, 1]`

**Feedforward** (per level):

```
For each output neuron o:
  sum = 0
  for each input i:
    sum += inputs[i] * weights[i][o]

  if (sum > biases[o]):
    outputs[o] = 1    // Neuron fires
  else:
    outputs[o] = 0    // Neuron silent
```

**Activation function**: Binary step (threshold at bias value). This produces crisp on/off decisions — the car either turns or doesn't, accelerates or doesn't. No sigmoid, ReLU, or other continuous activation.

**Why binary step?** The car's control system accepts boolean flags (`forward`, `left`, `right`, `reverse`). Continuous activations would need an additional threshold step. Binary step matches the output semantics directly.

---

### NeuralNetwork (Multi-Layer)

```typescript
class NeuralNetwork {
  levels: Level[];

  constructor(neuronCounts: number[]);
  static feedForward(givenInputs: number[], network: NeuralNetwork): number[];
  static trainStep(
    network: NeuralNetwork,
    inputs: number[],
    targets: number[],
    lr?: number | number[],
  ): boolean;
  static mutate(network: NeuralNetwork, amount: number): void;
  static crossover(net1: NeuralNetwork, net2: NeuralNetwork): NeuralNetwork;
  static mutateFromPool(brains: NeuralNetwork[], amount: number): NeuralNetwork;

  // Serialization helpers (replaces ad-hoc JSON clone patterns)
  static deserialize(data: NeuralNetwork): NeuralNetwork;
  static clone(network: NeuralNetwork): NeuralNetwork;
}
```

**Constructor**: Creates `neuronCounts.length - 1` levels, connecting consecutive layer sizes.

Example: `[6, 6, 4]` creates:

- Level 0: 6 inputs → 6 outputs (36 weights + 6 biases = 42 params)
- Level 1: 6 inputs → 4 outputs (24 weights + 4 biases = 28 params)
- Total: 70 parameters

**Feedforward** (full network):

```typescript
static feedForward(givenInputs: number[], network: NeuralNetwork): number[] {
  let outputs = Level.feedForward(givenInputs, network.levels[0]);
  for (let i = 1; i < network.levels.length; i++) {
    outputs = Level.feedForward(outputs, network.levels[i]);
  }
  return outputs;
}
```

---

## Imitation Learning (`ImitationTrainer`)

`ts/neural-network/imitationTrainer.ts` teaches a network to repeat examples by
backpropagation. Only the [Human Backpropagation mode](#human-backpropagation-mode)
uses it, through `CarBrainAdapter.createTrainer(brain)`.

```typescript
class ImitationTrainer {
  constructor(network: NeuralNetwork); // goes on from its weights
  train(pick: () => TrainingExample, options): boolean; // did it change?
}
```

- **Mini-batches with Adam.** Each call trains `batchCount` batches of
  `batchSize` examples drawn by `pick`; targets are 0 / 1, the loss is
  cross-entropy on a sigmoid output.
- **The step stays a step.** Hidden neurons use the real binary step in the
  forward pass and a sigmoid's slope in the backward pass (straight-through
  estimator), so training sees the network that drives.
- **No clamp.** The trainer keeps its own full-scale weights. After every call
  it writes them into the network with each neuron divided by its largest
  weight or bias. A neuron fires on `Σ w·x > bias`, which that division does not
  change, so the network decides exactly as trained and still has every value
  in `[-1, 1]`, like the genetic cars and the saved files.
- **Averaged weights.** The network gets a running average of the trained
  weights. A single batch can flip a step neuron near its threshold; the average
  drives the same from one second to the next.

The bias is subtracted (`z = Σ w·x − bias`), so its gradient has the opposite
sign to the usual `+ b` convention.

`NeuralNetwork.trainStep` is the earlier method: one example at a time, weights
clamped to `[-1, 1]` and pulled to 0 on every step. No page uses it any more. It
kept a few turns and lost them on a longer drive.

### What `CarLearningManager` adds

`ts/car/brain/carLearningManager.ts` decides what is learned and when:

- **It trains on the whole drive.** `DrivingMemory` keeps up to 20 000 straight
  frames and 20 000 manoeuvres (steering, reversing) and draws from both equally.
  When full it replaces a random example, not the oldest.
- **Reaction time.** A person presses a key about 8 frames after seeing the
  reason. A key is stored with what the sensors showed then (`observe` keeps the
  last frames). Paired with the present, every turn is learned too late; this
  mattered more than any other setting.
- **Repeated frames are skipped**: a frame that shows nothing new and changes no
  key is neither stored nor trained.
- **Crashes are forgotten.** `forgetCrash()` drops the last 1.5 s.
- **Autopilot.** Only the person's corrections are learned. In between, the brain
  goes over what it was shown (`rehearse`).
- **An adopted brain** (loaded from a file or from storage) has no memory of the
  drives that taught it. Its own uncorrected driving stands in for them, and
  training waits for 1800 examples, so that a first correction does not rewrite
  it. It still loses a little over several minutes of corrections.

### Measured limits

Tested without a browser, with the real `Car` and a simulated driver that presses
keys with a delay: share of 60 s drives without a crash after 5 minutes on
`circle.world`, always turning right.

| Driver's delay | Before (`trainStep`, 6 neurons, 3 min) | Now (16 neurons) |
| -------------- | -------------------------------------- | ---------------- |
| 0 frames       | 36 %                                   | 88 %             |
| 3 frames       | 31 %                                   | 98 %             |
| 6 frames       | 6 %                                    | 88 %             |

What does not work well, and why:

- **Another turn each time at the same junction** (about 66 % after 3 minutes):
  the sensors show the same picture with two answers. The network has no memory
  and no route.
- **Right-angle corners** (`mirror.world`, about 26 %): the car barely fits, and
  the 150 px rays see the corner late.
- **Another map**: little of the skill carries over.
- **The simple road with traffic**: no sensor layout that was tried learned to
  find the gap between moving cars. The page marks that mode as beta.

---

## Human Backpropagation Mode

A standalone simulator (`html/human-training.html`) that uses `ImitationTrainer` to
teach a neural network by having a human drive the car. The brain learns to
imitate the human's keypresses in real time — no genetic algorithm, no
population, no generations.

### How it works

The lesson has three steps, shown in the Learn tab and followed by
`TeachingProgress` (`ts/simulator/humanTraining/teachingProgress.ts`):

1. **Show** — the person drives; the brain trains on every new frame. After 30 s
   of driving (`SHOW_SECONDS`) the car takes the wheel. **Let it drive now** does
   it at once.
2. **It drives** — the autopilot is on. The panel counts the seconds without a
   crash or a correction.
3. **Correct** — a drive key overrides the brain and is learned. Steering keys
   alone leave the pedals to the brain, and the person keeps the wheel for 12
   frames after the last key, so the pauses between taps belong to the
   correction. **Show it more** goes back to step 1.

After a crash in world mode the car goes back three seconds (`CrashRewind`), so
the person can show it the turn it missed; after four crashes at one spot it goes
to the start. On the simple road it always goes to the start.

New brains have `HUMAN_TRAINING_HIDDEN_LAYERS` (16 neurons). A saved brain drives
as soon as the start dialog closes.

The keys **L** (learning on / off) and **P** (autopilot) do the same as the
switches under **More controls**. Both are `latchOnly` `KeyboardManager` bindings.
`Car.setAutopilot(true)` sets `controls.frozen`, so the keyboard stops writing the
effective controls while `humanControls` still tracks the held keys. Switching the
autopilot off gives the controls back to the keys held at that moment.

The network visualizer shows **match rings** on the output neurons (green: the
brain agrees with the key), and the accuracy covers the last 120 driving frames
(`AccuracyTracker`).

### Persistence

The brain is auto-saved to localStorage key `humanTrainedCar` (a single
`CarInfo` JSON) every ~60 frames, on crash, and on page unload — the cadence
and the key live in `BrainAutoSave`
(`ts/simulator/humanTraining/brainAutoSave.ts`). Reloading the
page restores the trained brain and resumes training. The panel's actions make
this visible with a dot and a text, "Saved" (green) or "Not saved yet" (orange),
and explicit **Save** / **.car** (download) / **Clear** buttons; **New brain** starts
fresh (via the config modal).

### Car configuration

A config modal (`<human-training-config-modal>`) shown on entry (and reopened by
the **New brain** button) lets the user set all car/sensor parameters (height,
width, hidden layers, max speed, accel, friction, physics model, ray
count/length/spread/offset, state-aware checkbox); it is pre-filled from the
saved brain's `CarInfo` when one exists. Day-to-day tweaks use the panel's **Car**
tab instead: **Rebuild the car** puts them into effect and keeps the trained
brain when the network topology is unchanged.

### Crash behavior

On crash, the car auto-respawns at the start position with the **same trained
brain** — training continues seamlessly. The brain is saved before respawn so
no progress is lost.

---

```
┌─────────────────────────────────────┐
│ INPUT LAYER (6 neurons)             │
│  [ray1, ray2, ray3, ray4, ray5,     │
│   speed]                            │
│  Values: 0.0–1.0 (normalized)      │
└────────────────┬────────────────────┘
                 │ 6×6 = 36 weights
┌────────────────▼────────────────────┐
│ HIDDEN LAYER (6 neurons)            │
│  Feature extraction                 │
│  Outputs: 0 or 1 (binary)          │
└────────────────┬────────────────────┘
                 │ 6×4 = 24 weights
┌────────────────▼────────────────────┐
│ OUTPUT LAYER (4 neurons)            │
│  [forward, left, right, reverse]    │
│  Outputs: 0 or 1 (binary)          │
└─────────────────────────────────────┘

Total parameters: 36 + 24 + 6 + 4 = 70 (weights + biases)
```

### Input Encoding

Legacy cars (`sensor.stateAware === false`):

| Input  | Source              | Range  | Meaning                           |
| ------ | ------------------- | ------ | --------------------------------- |
| ray1-N | `1 - sensor.offset` | [0, 1] | 0 = clear path, 1 = touching wall |
| speed  | `speed / maxSpeed`  | [0, 1] | 0 = stopped, 1 = max speed        |

State-aware cars (`sensor.stateAware: true`) interleave one state input per ray
between the distance inputs, so the input layer is `rayCount*2 + 1` instead of
`rayCount + 1`:

| Input       | Source                | Range  | Meaning                               |
| ----------- | --------------------- | ------ | ------------------------------------- |
| rayDist1-N  | `1 - sensor.distance` | [0, 1] | 0 = clear path, 1 = touching wall     |
| rayState1-N | `SensorReading.state` | [0, 1] | 0=green/off/absent, 0.5=yellow, 1=red |
| speed       | `speed / maxSpeed`    | [0, 1] | 0 = stopped, 1 = max speed            |

A state input is 0 for rays whose closest hit is a road border with no other
obstacle in front; it is non-zero when a traffic light (yellow=0.5, red=1) or
another car (1) sits in front of the wall hit.

### Output Decoding

| Output | Control            | Value | Effect          |
| ------ | ------------------ | ----- | --------------- |
| out[0] | `controls.forward` | 0/1   | Accelerate      |
| out[1] | `controls.left`    | 0/1   | Steer left      |
| out[2] | `controls.right`   | 0/1   | Steer right     |
| out[3] | `controls.reverse` | 0/1   | Brake / reverse |

### Configurable Architecture

The `hiddenLayers` parameter in `CarInfo` allows customizing the network depth:

- Default: `[6]` → architecture `[rayCount+1, 6, 4]` (legacy) or `[rayCount*2+1, 6, 4]` (state-aware)
- Custom: `[8, 6]` → architecture `[inputSize, 8, 6, 4]`

Input layer size is chosen by `CarBrainAdapter.inputLayerSize(rayCount, stateAware)`. When `rayCount` or `stateAware` changes, the entire network must be rebuilt (input layer size changes). `brainsCompatible()` rejects any brain swap whose input layer size does not match the target car, so state-aware and legacy brains never get cross-applied.

---

## Genetic Algorithm (Neuroevolution)

**Random source.** Every random draw below takes an optional `rng: RandomSource`
(`() => number`, `ts/math/utils.ts`) that defaults to `Math.random`: the
`NeuralNetwork` constructor, `mutate`, `crossover`, `mutateFromPool`,
`CarBrainAdapter.createBrain`, `CarLearningManager` (replay sampling and input
noise), `Car` (`CarOptions.rng`), `createCarsForTraining` and
`applyPoolToCars`. The code samples below write `Math.random()` for brevity.
Pass `mulberry32(seed)` to make a run repeatable — the training page does this
for `?seed=<n>` (see [Simulators.md](Simulators.md)). Two networks built or
mutated from the same seed are identical (`tests/unit/neural-network/network.test.ts`),
and `tests/unit/simulation/randomSource.test.ts` fails on a bare
`Math.random()` call in these modules.

### Mutation (`NeuralNetwork.mutate`)

```typescript
static mutate(network: NeuralNetwork, amount: number): void {
  for (const level of network.levels) {
    for (let i = 0; i < level.biases.length; i++) {
      level.biases[i] = lerp(level.biases[i], Math.random() * 2 - 1, amount);
    }
    for (let i = 0; i < level.weights.length; i++) {
      for (let j = 0; j < level.weights[i].length; j++) {
        level.weights[i][j] = lerp(level.weights[i][j], Math.random() * 2 - 1, amount);
      }
    }
  }
}
```

**`amount` controls mutation strength:**

| Amount | Effect                               | Use Case                |
| ------ | ------------------------------------ | ----------------------- |
| 0.0    | No change (exact copy)               | Elite preservation      |
| 0.05   | 5% nudge toward random value         | Fine-tuning good brains |
| 0.1    | 10% interpolation (default)          | Standard mutation       |
| 0.3    | 30% randomization                    | High exploration        |
| 1.0    | Completely random (ignores original) | Fresh start             |

The `lerp` formula: `original + (random - original) * amount` smoothly interpolates between preservation and randomization.

### Crossover (`NeuralNetwork.crossover`)

```typescript
static crossover(net1: NeuralNetwork, net2: NeuralNetwork): NeuralNetwork {
  const child = NeuralNetwork.clone(net1);
  for (const level of child.levels) {
    for (let i = 0; i < level.biases.length; i++) {
      if (Math.random() > 0.5) level.biases[i] = net2.levels[...].biases[i];
    }
    for (let i = 0; i < level.weights.length; i++) {
      for (let j = 0; j < level.weights[i].length; j++) {
        if (Math.random() > 0.5) level.weights[i][j] = net2.levels[...].weights[i][j];
      }
    }
  }
  return child;
}
```

Each gene (weight or bias) is randomly selected from one of two parents with 50/50 probability. This produces offspring with traits from both parents.

### Pool-Based Mutation (`NeuralNetwork.mutateFromPool`)

```typescript
static mutateFromPool(brains: NeuralNetwork[], amount: number): NeuralNetwork {
  const parent1 = brains[Math.floor(Math.random() * brains.length)];
  const parent2 = brains[Math.floor(Math.random() * brains.length)];
  const child = NeuralNetwork.crossover(parent1, parent2);
  NeuralNetwork.mutate(child, amount);
  return child;
}
```

1. Select two random parents from the elite pool
2. Crossover their genes (50/50 per gene)
3. Apply mutation at the given rate
4. Return the new individual

This combines **exploitation** (crossover from proven parents) with **exploration** (mutation adds novelty).

---

## Training Manager Integration

`TrainingSession` (`ts/simulation/genetics/trainingSession.ts`) runs the evolutionary process using `poolManager.ts` functions; `<training-panel>` only displays it:

### Population Generation (`createCarsForTraining`)

```typescript
function createCarsForTraining(count, type, config, startInfo, rng?): Car[] {
  // Create N cars at the start position with given config
  // All cars are identical initially (same position, same physics)
}
```

### Brain Application (`applyPoolToCars`)

Brain data flows through `CarBrainAdapter` — the Car class never imports
`NeuralNetwork` directly. PoolManager uses `as NeuralNetwork` casts internally:

```typescript
function applyPoolToCars(cars, pool, mutationRate): void {
  const brains = pool.filter((c) => c.brain).map((c) => c.brain);

  for (let i = 0; i < cars.length; i++) {
    if (i < brains.length) {
      // Elitism: exact copy of pool member (via CarBrainAdapter.clone)
      cars[i].brain = CarBrainAdapter.clone(brains[i]);
    } else {
      // Offspring: crossover + mutation from pool
      cars[i].brain = CarBrainAdapter.mutateFromPool(brains, mutationRate);
    }
  }
}
```

The adapter's `clone` and `mutateFromPool` internally cast to `NeuralNetwork`
and delegate to `NeuralNetwork.clone` / `NeuralNetwork.mutateFromPool`.

### Full Generation Cycle

```
Generation N:
  ┌─────────────────────────────────────────────────┐
  │ 1. createCarsForTraining(count, 'AI', config)   │
  │ 2. applyPoolToCars(cars, savedPool, rate)       │
  │    → First K: exact copies (elitism)            │
  │    → Rest: crossover + mutate (offspring)       │
  ├─────────────────────────────────────────────────┤
  │ 3. Simulation runs... (all cars drive)          │
  │    → Each car: sense → think → act → move       │
  │    → Damaged cars stop                          │
  │    → fitness tracked per frame                  │
  ├─────────────────────────────────────────────────┤
  │ 4. Generation ends (user clicks 🧬):           │
  │    → getTopCarInfoPool(cars, fitness, poolSize) │
  │    → Sort by fitness, take top K as CarInfo     │
  │    → savePoolToStorage(pool)                    │
  │ 5. Next generation: goto step 1                 │
  └─────────────────────────────────────────────────┘
```

### Configurable Parameters (via UI)

| Parameter     | Range     | Default | Effect                                      |
| ------------- | --------- | ------- | ------------------------------------------- |
| Car Count     | 0–5000    | 100     | Population size per generation              |
| Pool Size     | 1–20      | 5       | Number of elite survivors (K)               |
| Mutation Rate | 0.001–1.0 | 0.1     | `amount` param for `NeuralNetwork.mutate()` |

### Evolutionary Pressure

- **Elitism**: Top K brains survive unchanged → ensures quality never decreases
- **Crossover**: Combines successful traits from two parents → explores between solutions
- **Mutation**: Random perturbation → introduces novelty and prevents local optima
- **Selection**: Only top K survive → strong pressure toward better fitness
- **Diversity**: Random parent pairing within pool → prevents premature convergence

---

## Network Visualizer (`ts/neural-network/visualizer.ts`)

Real-time, **interactive** rendering of the neural network's internal state on a
dedicated canvas. `NetworkVisualizer` is a stateful instance: it caches the
geometry it builds each frame (a `NetworkLayout` of neurons and connections) so
the owning canvas can hit-test the mouse and reveal exact numeric values on
hover.

```typescript
class NetworkVisualizer {
  // Draw the whole network; `time` (ms) drives the signal-flow animation.
  // `match` (optional) draws green/red rings on output neurons to show
  // whether the brain's output matches the human's keypress — used by
  // the Human Backpropagation mode.
  draw(
    ctx: CanvasRenderingContext2D,
    network: NeuralNetwork,
    time: number,
    stateAware?: boolean,
    match?: (boolean | null)[],
  ): void;

  // Mouse/keyboard interactivity (wired by the simulator shell).
  setMouse(x: number, y: number): boolean; // returns true when over an element
  clearMouse(): void; // call on mouseleave
  handleClick(x: number, y: number): boolean; // consumes clicks on the toggle
  toggleDensity(): void; // show every value at once (bound to the `v` key)
}
```

### Visual Layout

```
┌─────────────────────────────────────┐
│  Output Layer       ↥  ↤  ↦  ↧    │  (top)
│        ↕ weight connections         │
│  Hidden Layer       ○  ○  ○  ○  ○  ○│
│        ↕ weight connections         │
│  Input Layer        ○  ○  ○  ○  ○  ○│  (bottom)
│                    ray1 … rayN speed │
└─────────────────────────────────────┘
```

Rows run bottom-to-top (input at bottom, output at top). The input row is
labelled `ray1…rayN` plus the trailing `speed` input; the output row shows the
control arrows.

### Colour palette (diverging amber ↔ cyan)

A visualizer-local palette replaces the shared `getRGBA()` (which stays
untouched for car/sensor rendering). It reads strongly on the black canvas:

- **Positive** values → amber → yellow (`#FFB000` … `#FFE44D`).
- **Negative** values → **cyan** (`#00E5FF`) instead of the old hard-to-see dark
  blue.
- Magnitude is encoded with lightness **and** line width; alpha has a floor
  (`0.25 + 0.75·|value|`) so weak weights stay faintly visible instead of
  disappearing.

An always-on **legend** (cyan −1 → dark 0 → amber +1) sits in the bottom-left
corner next to the density-toggle button.

### Visual Elements

**Nodes (Neurons)**:

- Dark disc with a glowing radial-gradient core coloured by the activation.
- Output/hidden neurons carry a **static** dashed **bias ring** (colour = bias
  sign/magnitude). Input neurons have no bias ring.

**Connections (Weights)**:

- Lines from input nodes (bottom) to output nodes (top).
- Colour by weight (amber positive / cyan negative); thickness ∝ |weight|.

**Signal-flow animation**:

- For each connection the live `signal = input × weight` is computed. Connections
  actually carrying signal show **travelling particles** moving input→output,
  with speed, size and brightness ∝ |signal|. Idle connections stay calm dim
  lines. Particle phase is derived from `time` (no per-frame allocation).
- This replaces the old, meaningless global dashed-line scroll — motion now
  reflects what the network is really doing for the current inputs.

**Output Labels** (top layer only):

| Symbol | Meaning |
| ------ | ------- |
| ↥      | Forward |
| ↤      | Left    |
| ↦      | Right   |
| ↧      | Reverse |

### Hover inspection

- **Hover a neuron** → a white highlight ring appears, its activation `a=` and
  bias `b=` are shown beside it, **every connection weight** (both incoming and
  outgoing) is labelled near its far end, and unrelated elements dim to reduce
  clutter.
- **Hover a connection** → the line brightens and a cursor tooltip shows the
  `weight`, the source `input`, the live `contrib = input × weight`, and the
  `src → dst` neuron indices. The tooltip is clamped to stay on-canvas.
- **Density toggle** (`v` key or the on-canvas `values (v)` button) shows every
  neuron/weight value at once — handy for screenshots. Default off.

### Real-time Updates

The visualizer redraws every render frame with the current network state of the
car selected by the toolbar tracking mode — the best AI car by default, or the
user-controlled KEYS car when tracking is set to "keys" (which also reveals the
KEYS car's sensor rays on the main canvas). This shows:

- Which sensors are detecting obstacles (input layer lights up)
- How hidden neurons respond to the pattern (feature extraction visible)
- Which control outputs are active (output layer shows current decisions)
- Which weights are strong/weak (connection colours and thickness)
- **Where signal is actually flowing** right now (travelling particles)

This provides immediate visual feedback during training — you can see the
network "thinking" as it navigates obstacles, and hover any neuron or connection
to read its exact learned values.

---

## Reference notes

Detailed notes that used to live in `AGENTS.md`. `AGENTS.md` keeps the rule each one supports as one line; the reasoning, the names and the history are here.

### `Brain` is the adapter's alias of the network

`export type Brain = NeuralNetwork` lives in `ts/car/brain/carBrainAdapter.ts`, the one file under `ts/car/` allowed to import the network (`scripts/layers.mjs`). `Car.brain` and `CarInfo.brain` are typed `Brain`, so consumers read `brain.levels` directly: the `as NeuralNetwork` casts in the adapter, the pool manager, the shell, the human-training simulator and the Store panel are gone. A brain read from a file or from storage is plain JSON with the same shape — `parseCarInfo` checks it — and `NeuralNetwork` has no instance methods, so the alias is true for saved brains too. It was `Brain = unknown` before; the runtime import graph is unchanged. The two compatibility checks stay because they answer different questions: `CarBrainAdapter.brainsCompatible(brain, rayCount, stateAware)` (does this brain fit this sensor?) and `poolManager.brainsCompatible(a, b)` (do two brains have the same layers?).

### `trainStep` per-output LR

`NeuralNetwork.trainStep` accepts `lr: number | number[]`. When an array `[f, l, r, rev]`, per-neuron LR applies **only to the last (output) level** — hidden levels always use `lr[0]` as a single scalar to avoid out-of-bounds `undefined` → `NaN`.

### `trainStep` safety guards

All weight/bias updates have `!isFinite(delta)` and `!isFinite(effectiveLR)` guards to skip corrupted values, and every updated weight/bias is clamped to `[-1, 1]` (the genetic cars' range) so backprop brains stay scale-consistent with evolved ones — the visualizer/inspector need no special handling.

### Learning lives in `CarLearningManager`

`Car` holds one and delegates `learningRate`, `lastBrainOutput`, `brainChangedThisFrame`, `forgetCrash` and `adoptBrain` to it. It reaches the network only through `CarBrainAdapter`, and is inert for cars that do not learn. See "What `CarLearningManager` adds" above.

### `CarBrainAdapter.buildInput()` extracted

A static method returning the raw input vector (offsets array) without running inference. Used by the replay buffer to store inputs. `computeControls()` delegates to it internally.

### Neural network uses binary step activation

(not sigmoid/ReLU) for inference, for every car. Training uses the slope of a sigmoid instead (`ImitationTrainer`).
