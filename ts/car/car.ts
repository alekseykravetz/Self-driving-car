import { Sensor, type SensorTrafficControl } from './sensors/sensor.js';
import { Controls } from './controls/controls.js';
import type { ControlSource } from './controls/controlSource.js';
import { CarPhysics } from './physics/carPhysics.js';
import type { CarDrawData } from './rendering/carRenderer.js';
import { CarBrainAdapter, type Brain } from './brain/carBrainAdapter.js';
import {
  CarLearningManager,
  type ControlSnapshot,
} from './brain/carLearningManager.js';
import {
  STEERING_SPEED,
  CORRECTION_HOLD_FRAMES,
  DEFAULT_CAR_CONFIG,
  NN_OUTPUT_COUNT,
  DEFAULT_HIDDEN_LAYERS,
  REALISTIC_STEER_RATE,
  type PhysicsModel,
} from './config.js';
import type { Point } from '../math/primitives/point.js';
import type { RandomSource } from '../math/utils.js';
import type { ControlsState } from './carState.js';

export interface CarInfo {
  brain?: Brain;
  maxSpeed: number;
  friction: number;
  acceleration: number;
  width: number;
  height: number;
  hiddenLayers?: number[];
  physicsModel?: PhysicsModel;
  sensor: {
    rayCount: number;
    raySpread: number;
    rayLength: number;
    rayOffset: number;
    stateAware?: boolean;
  };
}

export interface CarOptions {
  x: number;
  y: number;
  controlType: string;
  width?: number;
  height?: number;
  angle?: number;
  maxSpeed?: number;
  acceleration?: number;
  friction?: number;
  color?: string;
  hiddenLayers?: number[];
  physicsModel?: PhysicsModel;
  sensor?: {
    rayCount?: number;
    raySpread?: number;
    rayLength?: number;
    rayOffset?: number;
    stateAware?: boolean;
  };
  callbacks?: CarCallbacks;
  /**
   * Source of this car's randomness: the initial brain weights and the
   * human-backprop replay sampling. Default `Math.random`.
   */
  rng?: RandomSource;
}

export interface CarCallbacks {
  onDamaged?: () => void;
  onEngineUpdate?: (speed: number, maxSpeed: number) => void;
}

export class Car {
  name?: string;
  type: string;
  color: string;
  useBrain: boolean;
  hiddenLayers: number[];
  physicsModel: PhysicsModel;

  x: number;
  y: number;
  width: number;
  height: number;
  speed: number;
  acceleration: number;
  maxSpeed: number;
  friction: number;
  angle: number;
  damaged: boolean;
  fitness: number;
  polygon: Point[];

  sensor?: Sensor;
  brain?: Brain;
  /** Who drives: the built-in `Controls`, or a source a page assigns. */
  controls: ControlSource;

  // Race-only fields, absent for training/traffic cars.
  finishTime?: number;
  progress?: number;

  physics: CarPhysics;

  #callbacks?: CarCallbacks;

  #learningFromHuman: boolean = false;
  #autopilot: boolean = false;
  /** Frames for which the person still has the wheel in autopilot. */
  #correctionFrames = 0;
  #learning: CarLearningManager;
  #rng: RandomSource | undefined;

  constructor(opts: CarOptions) {
    this.x = opts.x;
    this.y = opts.y;
    this.width = opts.width ?? DEFAULT_CAR_CONFIG.width;
    this.height = opts.height ?? DEFAULT_CAR_CONFIG.height;

    this.color = opts.color ?? 'blue';
    this.type = opts.controlType;

    this.speed = 0;
    this.acceleration = opts.acceleration ?? DEFAULT_CAR_CONFIG.acceleration;
    this.maxSpeed = opts.maxSpeed ?? DEFAULT_CAR_CONFIG.maxSpeed;
    this.friction = opts.friction ?? DEFAULT_CAR_CONFIG.friction;
    this.angle = opts.angle ?? 0;
    this.damaged = false;

    this.fitness = 0;
    this.hiddenLayers = opts.hiddenLayers ?? DEFAULT_HIDDEN_LAYERS;
    this.physicsModel = opts.physicsModel ?? 'arcade';

    this.useBrain = opts.controlType === 'AI';

    this.#callbacks = opts.callbacks;
    this.#rng = opts.rng;
    this.#learning = new CarLearningManager(opts.rng);

    if (opts.controlType !== 'DUMMY') {
      this.sensor = new Sensor(opts.sensor);
      this.brain = CarBrainAdapter.createBrain(
        [
          CarBrainAdapter.inputLayerSize(
            this.sensor.rayCount,
            this.sensor.stateAware,
          ),
          ...this.hiddenLayers,
          NN_OUTPUT_COUNT,
        ],
        this.#rng,
      );
    }
    this.controls = new Controls(opts.controlType);

    this.physics = new CarPhysics();

    this.polygon = this.physics.createPolygon(this);
  }

  static fromInfo(opts: CarOptions, info?: CarInfo | null): Car {
    const car = new Car(opts);
    if (info) {
      car.load(info);
    }
    return car;
  }

  load(info: CarInfo): void {
    if (info.brain) {
      try {
        const deserialized = CarBrainAdapter.deserialize(info.brain);
        if (deserialized) {
          this.brain = deserialized;
        }
      } catch {
        // Fall through — keep existing brain or create fresh below
      }
    }
    if (info.hiddenLayers) {
      this.hiddenLayers = [...info.hiddenLayers];
    }
    if (info.physicsModel) {
      this.physicsModel = info.physicsModel;
    }
    const dimsChanged =
      (info.width && info.width !== this.width) ||
      (info.height && info.height !== this.height);
    this.maxSpeed = info.maxSpeed;
    this.friction = info.friction;
    this.acceleration = info.acceleration;
    if (info.width) this.width = info.width;
    if (info.height) this.height = info.height;
    if (dimsChanged) {
      this.polygon = this.physics.createPolygon(this);
    }
    if (this.sensor) {
      this.sensor.rayCount = info.sensor.rayCount;
      this.sensor.raySpread = info.sensor.raySpread;
      this.sensor.rayLength = info.sensor.rayLength;
      this.sensor.rayOffset = info.sensor.rayOffset;
      this.sensor.stateAware = info.sensor.stateAware ?? false;
      if (!info.brain && this.useBrain) {
        this.brain = CarBrainAdapter.createBrain(
          [
            CarBrainAdapter.inputLayerSize(
              this.sensor.rayCount,
              this.sensor.stateAware,
            ),
            ...this.hiddenLayers,
            NN_OUTPUT_COUNT,
          ],
          this.#rng,
        );
      }
      if (
        this.brain &&
        !CarBrainAdapter.brainsCompatible(
          this.brain,
          this.sensor.rayCount,
          this.sensor.stateAware,
        )
      ) {
        this.brain = undefined;
      }
    }
  }

  toInfo(): CarInfo {
    return {
      brain: this.brain ? CarBrainAdapter.serialize(this.brain) : undefined,
      maxSpeed: this.maxSpeed,
      friction: this.friction,
      acceleration: this.acceleration,
      width: this.width,
      height: this.height,
      hiddenLayers: [...this.hiddenLayers],
      physicsModel: this.physicsModel,
      sensor: {
        rayCount: this.sensor?.rayCount ?? DEFAULT_CAR_CONFIG.sensor.rayCount,
        raySpread:
          this.sensor?.raySpread ?? DEFAULT_CAR_CONFIG.sensor.raySpread,
        rayLength:
          this.sensor?.rayLength ?? DEFAULT_CAR_CONFIG.sensor.rayLength,
        rayOffset:
          this.sensor?.rayOffset ?? DEFAULT_CAR_CONFIG.sensor.rayOffset,
        stateAware: this.sensor?.stateAware ?? false,
      },
    };
  }

  #applySteering(): void {
    if (this.speed === 0) return;

    const turnRate =
      this.physicsModel === 'realistic'
        ? REALISTIC_STEER_RATE * Math.abs(this.speed)
        : STEERING_SPEED;

    const tilt = this.controls.analogSteering();
    if (tilt !== null) {
      this.angle -= tilt * turnRate;
    } else {
      const flip = this.speed > 0 ? 1 : -1;
      if (this.controls.left) {
        this.angle += turnRate * flip;
      }
      if (this.controls.right) {
        this.angle -= turnRate * flip;
      }
    }
  }

  #computeControlsState(): ControlsState {
    return {
      forward: this.controls.forward,
      reverse: this.controls.reverse,
    };
  }

  update(
    polygons: Point[][] = [],
    trafficControls?: SensorTrafficControl[],
    otherCars?: Point[][],
  ): void {
    this.#processBrain(polygons, trafficControls, otherCars);
    this.#applySteering();

    const collisionPolygons =
      otherCars && otherCars.length > 0 ? polygons.concat(otherCars) : polygons;
    const becameDamaged = this.physics.update(
      this,
      this.#computeControlsState(),
      collisionPolygons,
    );
    if (becameDamaged) {
      this.#callbacks?.onDamaged?.();
    }

    this.#syncEngine();
  }

  #processBrain(
    polygons: Point[][],
    trafficControls?: SensorTrafficControl[],
    otherCars?: Point[][],
  ): void {
    this.#learning.resetFrame();
    if (this.sensor && this.brain) {
      this.sensor.update(
        this.x,
        this.y,
        this.angle,
        polygons,
        trafficControls,
        otherCars,
      );
      const output = CarBrainAdapter.computeControls(
        this.sensor.readings,
        this.speed,
        this.maxSpeed,
        this.brain,
        this.sensor.sensorReadings,
        this.sensor.stateAware,
      );
      this.#learning.setLastBrainOutput(output);
      if (this.controls instanceof Controls) {
        // Who drives the effective controls this frame.
        if (this.#autopilot) {
          Object.assign(this.controls, this.#autopilotControls(output));
        } else if (this.useBrain) {
          Object.assign(this.controls, output);
        }

        if (this.#learningFromHuman && !this.damaged) this.#learn(this.brain);
      }
    } else if (this.sensor) {
      this.sensor.update(
        this.x,
        this.y,
        this.angle,
        polygons,
        trafficControls,
        otherCars,
      );
    }
  }

  /**
   * Learn from the person only: from the keys while they drive, and from their
   * corrections in autopilot — never from the brain's own driving. While the
   * brain drives, it goes over what it was shown.
   */
  #learn(brain: Brain): void {
    const inputs = this.#buildBrainInput();
    this.#learning.observe(inputs);
    if (this.#autopilot && !this.correcting) {
      this.#learning.rehearse(brain, inputs, this.lastBrainOutput);
      return;
    }
    const { forward, left, right, reverse } = this.controls;
    if (forward || left || right || reverse) {
      this.#learning.learn({
        brain,
        inputs,
        controls: { forward, left, right, reverse },
      });
    }
  }

  /**
   * Autopilot: the brain drives, and a key held by the person overrides it.
   * Steering keys alone leave the pedals to the brain, so a correction is one
   * tap and does not teach the car to let go of the accelerator. The person
   * keeps the wheel for a moment after the last key: the pauses between taps
   * are part of the correction.
   */
  #autopilotControls(output: ControlSnapshot): ControlSnapshot {
    const human = (this.controls as Controls).humanControls;
    const pedals = human.forward || human.reverse;
    if (pedals || human.left || human.right) {
      this.#correctionFrames = CORRECTION_HOLD_FRAMES;
    } else if (this.#correctionFrames > 0) {
      this.#correctionFrames--;
    }
    if (!this.correcting) return output;
    return {
      forward: pedals ? human.forward : output.forward,
      reverse: pedals ? human.reverse : output.reverse,
      left: human.left,
      right: human.right,
    };
  }

  #syncEngine(): void {
    if (!this.#callbacks?.onEngineUpdate) return;
    this.#callbacks.onEngineUpdate(this.speed, this.maxSpeed);
  }

  #buildBrainInput(): number[] {
    return CarBrainAdapter.buildInput(
      this.sensor!.readings,
      this.speed,
      this.maxSpeed,
      this.sensor!.sensorReadings,
      this.sensor!.stateAware,
    );
  }

  toDrawData(): CarDrawData {
    return {
      polygon: this.polygon,
      damaged: this.damaged,
      color: this.color,
      name: this.name,
      sensor: this.sensor?.toDrawData(),
      x: this.x,
      y: this.y,
      angle: this.angle,
      width: this.width,
      height: this.height,
    };
  }

  setCallbacks(cb: CarCallbacks): void {
    this.#callbacks = cb;
  }

  setLearningFromHuman(enabled: boolean): void {
    this.#learningFromHuman = enabled;
  }

  get learningFromHuman(): boolean {
    return this.#learningFromHuman;
  }

  setAutopilot(enabled: boolean): void {
    this.#autopilot = enabled;
    this.#correctionFrames = 0;
    if (this.controls instanceof Controls) {
      this.controls.frozen = enabled;
      // The wheel goes back to the keys: whatever is held now, else nothing.
      if (!enabled) Object.assign(this.controls, this.controls.humanControls);
    }
  }

  get autopilot(): boolean {
    return this.#autopilot;
  }

  /** In autopilot: the person is steering, not the brain. */
  get correcting(): boolean {
    return this.#correctionFrames > 0;
  }

  /** Drive with a brain taught elsewhere, and go on teaching it. */
  adoptBrain(brain: Brain): void {
    this.brain = brain;
    this.#learning.adoptBrain();
  }

  /** The car crashed: do not learn from what led to it. */
  forgetCrash(): void {
    this.#learning.forgetCrash();
  }

  set learningRate(v: number) {
    this.#learning.learningRate = v;
  }

  get learningRate(): number {
    return this.#learning.learningRate;
  }

  setLearningRate(v: number): void {
    this.#learning.setLearningRate(v);
  }

  get lastBrainOutput(): {
    forward: boolean;
    left: boolean;
    right: boolean;
    reverse: boolean;
  } {
    return this.#learning.lastBrainOutput;
  }

  get brainChangedThisFrame(): boolean {
    return this.#learning.brainChangedThisFrame;
  }

  respawn(startInfo: {
    x: number;
    y: number;
    angle: number;
    speed?: number;
  }): void {
    this.x = startInfo.x;
    this.y = startInfo.y;
    this.angle = startInfo.angle;
    this.speed = startInfo.speed ?? 0;
    this.damaged = false;
    this.#correctionFrames = 0;
    this.fitness = 0;
    this.polygon = this.physics.createPolygon(this);
  }
}
