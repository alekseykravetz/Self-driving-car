import { SimulatorShell } from '../core/simulatorShell.js';
import type { LayoutArrangement } from '../rendering/layoutManager.js';
import type { SimulatorPageHost } from '../views/simulatorPageHost.js';
import { KeyboardManager } from '../../input/keyboardManager.js';
import { zoomViewBindings } from '../../input/viewShortcuts.js';
import {
  driveKeyBindings,
  visualizerDensityBinding,
} from '../../input/simulatorShortcuts.js';
import { ShortcutsToolbarElement } from '../../ui/molecules/shortcutsToolbar.js';
import { StoreManager } from '../../store/storeManager.js';
import { loadWorldOrEmpty } from '../../world/loader/loadWorld.js';
import { Point } from '../../math/primitives/point.js';
import type { CarInfo } from '../../car/car.js';
import { Car as CarClass } from '../../car/car.js';
import { CarBrainAdapter } from '../../car/brain/carBrainAdapter.js';
import type { Controls } from '../../car/controls/controls.js';
import type { World } from '../../world/world.js';
import { SimpleWorld } from '../../world/simple/simpleWorld.js';
import { getWorldStartInfo } from '../../world/startInfo.js';
import type { StartInfo } from '../../world/startInfo.js';
import { wireMiniMapWheelZoom } from '../../mini-map/miniMap.js';
import { SpatialHashGrid } from '../../math/spatialGrid.js';
import type { GridSegment } from '../../math/spatialGrid.js';
import { TrafficControlGrid } from '../../math/trafficControlGrid.js';
import { scale } from '../../math/utils.js';
import { buildRoadBorders } from '../../simulation/spatialGridUtils.js';
import { queryBordersNearCar } from '../../simulation/spatialGridUtils.js';
import {
  buildTrafficControls,
  queryTrafficControlsNearCar,
} from '../../simulation/trafficControlUtils.js';
import {
  DEFAULT_CAR_CONFIG,
  HUMAN_TRAINING_HIDDEN_LAYERS,
} from '../../car/config.js';
import {
  SIMPLE_MODE_CONFIG,
  SimpleSimState,
  updateSimpleTraffic,
  updateSimpleCars,
} from '../training/modes/simpleModeBehavior.js';
import { generateInitialTraffic } from '../training/modes/trafficFactory.js';
import { brainsCompatible } from '../../simulation/genetics/poolManager.js';
import { downloadCarFiles } from '../../simulation/genetics/storageManager.js';
import { readJson, remove, writeString } from '../../storage/localStore.js';
import { pxPerFrameToKmh } from '../../math/worldUnits.js';
import type { IWorld } from '../../world/types.js';
import { HumanTrainingPanelElement } from '../../ui/organisms/humanTrainingPanel.js';
import { HumanTrainingConfigModalElement } from '../../ui/organisms/humanTrainingConfigModal.js';
import { optionalElement, requireElement } from '../../ui/atoms/dom.js';
import { AccuracyTracker } from './accuracyTracker.js';
import { BrainAutoSave, HUMAN_TRAINED_CAR_KEY } from './brainAutoSave.js';
import { CrashRewind } from './crashRewind.js';
import { TeachingProgress } from './teachingProgress.js';
import { drawCar } from '../../car/rendering/carRenderer.js';

/** How long a line of advice stays: 6 s. */
const HINT_FRAMES = 360;

export class HumanBackpropSimulator extends SimulatorShell {
  protected override arrangement: LayoutArrangement = 'docked';
  #mode: 'simple' | 'world';
  #panel: HumanTrainingPanelElement;
  #configModal: HumanTrainingConfigModalElement;
  #car: CarClass | null = null;
  world: IWorld | null = null;
  roadBorders: Point[][] | null = null;
  #borderGrid: SpatialHashGrid = new SpatialHashGrid(150);
  #trafficGrid: TrafficControlGrid = new TrafficControlGrid(150);
  #simpleState: SimpleSimState = new SimpleSimState();
  #keyboardManager: KeyboardManager | null = null;

  // Rolling brain-vs-human agreement shown in the panel and visualizer.
  #accuracyTracker = new AccuracyTracker();
  #trainingFrames: number = 0;
  #progress = new TeachingProgress();
  #rewind = new CrashRewind();
  /** One line of advice under the steps, until `#hintFrames` run out. */
  #hint = '';
  #hintFrames = 0;
  // Persists the brain on demand and every 60 simulator updates. The car is
  // looked up lazily, so it always saves whichever car is current.
  #brainAutoSave = new BrainAutoSave({
    getCarInfo: () => this.#car?.toInfo() ?? null,
    storage: {
      // BrainAutoSave reports a thrown write through onSaveFailed.
      setItem: (_key, value) => {
        if (!writeString(HUMAN_TRAINED_CAR_KEY, value)) {
          throw new Error('browser storage refused the write');
        }
      },
    },
    onSaved: () => {
      this.#brainSaveFailed = false;
      this.#panel.setSaveState(true);
      if (this.#statusSaysUnsaved) this.#setStatus('Brain: saved');
    },
    onSaveFailed: (error) => this.#onBrainSaveFailed(error),
  });
  #brainSaveFailed = false;
  /** The driving car got the saved brain, not a new one. */
  #brainWasLoaded = false;
  /** The status line says that nothing is saved: the next save corrects it. */
  #statusSaysUnsaved = false;
  /** The form as it was when the driving car was built from it. */
  #runningCarConfig: CarInfo | null = null;

  #brainInspectorCounter = 0;
  #BRAIN_INSPECTOR_INTERVAL = 10;

  constructor(
    gameCanvas: HTMLCanvasElement,
    networkCanvas: HTMLCanvasElement,
    miniMapCanvas: HTMLCanvasElement,
    cameraCanvas: HTMLCanvasElement,
    host: SimulatorPageHost,
  ) {
    super(gameCanvas, networkCanvas, miniMapCanvas, cameraCanvas, host);
    // A human drives here: one simulated second is one real second.
    this.useRealTimePacing();

    // Scroll-to-zoom the mini-map (the main viewport already zooms on wheel).
    wireMiniMapWheelZoom(this.miniMapCanvas, () => this.miniMap);

    this.#mode =
      new URLSearchParams(window.location.search).get('mode') === 'simple'
        ? 'simple'
        : 'world';
    this.#panel = requireElement(
      'human-training-panel',
      HumanTrainingPanelElement,
    );
    this.#configModal = requireElement(
      'human-training-config-modal',
      HumanTrainingConfigModalElement,
    );

    this.useDockedPanel(this.#panel);
    this.usePhoneNav(
      [
        { id: 'learn', icon: 'graduation', label: 'Learn', tab: 'learn' },
        { id: 'brain', icon: 'brain', label: 'Brain', tab: 'brain' },
        {
          id: 'restart',
          icon: 'restart',
          label: 'Restart',
          primary: true,
          run: () => this.#restartDrive(),
        },
        { id: 'car', icon: 'car', label: 'Car', tab: 'car' },
      ],
      this.#panel,
    );
    this.toolbarPanel.setControlsHiddenListener(() => {});
    this.#panel.setMode(this.#mode);
    this.#initMode();
    this.#wirePanel();
    this.#initPauseToggleClicks();
    this.#initKeyboardManager();
    this.#configModal.setKeyboardManager(this.#keyboardManager);
    this.#openConfigModal('entry');
    window.addEventListener('beforeunload', () =>
      this.#brainAutoSave.saveNow(),
    );
    this.animate(0);
  }

  #initMode(): void {
    // Only the training page draws that overlay.
    this.toolbarPanel.hideCameraDebug();
    if (this.#mode === 'world') {
      this.toolbarPanel.configureSelectors({
        carMode: 'single',
        onWorldSelected: (entry) =>
          this.switchWorld((entry?.data as World | null) ?? null, (world) =>
            this.#initWorld(world),
          ),
      });
      this.toolbarPanel.hideGroups('car', 'tracking', 'tracking-sep');
      this.toolbarPanel.hideSelectedCarRow();
      const storeWorld =
        StoreManager.getActiveWorld() ?? StoreManager.getEditorWorld();
      this.#initWorld((storeWorld as World | null) ?? null);
    } else {
      this.toolbarPanel.hideGroups('world', 'borders', 'borders-sep');
      this.toolbarPanel.configureSelectors({ carMode: 'single' });
      this.toolbarPanel.showOnlyGroups(
        'viewport',
        'performance-sep',
        'performance',
      );
      this.layoutToolbar.setDefaultLayoutMode('camera-big');
      this.mapStrip = true;

      const simpleWorld = new SimpleWorld(
        this.gameCanvas.width / 2,
        SIMPLE_MODE_CONFIG.simpleRoadWidth,
      );
      this.world = simpleWorld;
      const startInfo = this.getStartInfo();
      this.openWorldView({
        graph: simpleWorld.graph,
        zoom: 1,
        offset: new Point(-simpleWorld.getCenter(), -100),
        viewportMode: this.toolbarPanel.viewportMode,
        cameraStart: startInfo,
      });
      this.#simpleState.traffic = generateInitialTraffic(
        (lane) => simpleWorld.getLaneCenter(lane),
        startInfo.angle,
      );
      this.updateRoadBorders();
      this.#snapCameraToStart();
    }
  }

  #initWorld(worldInfo: World | null): void {
    this.world = loadWorldOrEmpty(worldInfo);
    this.#rewind.reset();
    this.openWorldView({
      graph: this.world.graph,
      zoom: this.world.zoom ?? 1,
      offset: this.world.offset ?? new Point(0, 0),
      viewportMode: this.toolbarPanel.viewportMode,
      cameraStart: this.getStartInfo(),
    });
    this.updateRoadBorders();
    this.#rebuildGrid();
    this.#snapCameraToStart();
  }

  #openConfigModal(context: 'entry' | 'new-brain'): void {
    const savedInfo = readJson<CarInfo>(HUMAN_TRAINED_CAR_KEY);
    let defaults: CarInfo;
    if (context === 'new-brain') {
      defaults = this.#defaultCarInfo();
    } else if (this.#car) {
      defaults = this.#car.toInfo();
    } else if (savedInfo) {
      defaults = savedInfo;
    } else {
      defaults = this.#defaultCarInfo();
    }
    // Hold update()/draw() while the config modal is open, so brain training,
    // canvas/camera redraw, and the periodic brain-inspector rebuild don't run
    // behind it.
    this.setModalOpen(true);
    this.#configModal.open({
      defaults,
      lockedToSavedBrain: false,
      onStart: (result) => {
        this.setModalOpen(false);
        // "New brain" always starts from random weights; entry reuses the saved
        // brain when its topology matches the chosen config.
        if (context === 'new-brain') {
          this.#accuracyTracker.resetWindow();
          this.#applyConfigAndCreateCar(result.carConfig, null);
        } else {
          this.#applyConfigAndCreateCar(result.carConfig, savedInfo);
          // A brain that was taught before shows what it can do.
          if (this.#brainWasLoaded) {
            this.#askAutopilot(true);
            this.#warnOfSmallBrain();
          }
        }
      },
      onCancel: () => {
        this.setModalOpen(false);
        this.#onConfigCancel(context);
      },
    });
  }

  #applyConfigAndCreateCar(
    carConfig: CarInfo,
    savedInfo: CarInfo | null,
  ): void {
    this.#trainingFrames = 0;
    this.#brainWasLoaded = false;
    this.#progress.reset();
    this.#rewind.reset();
    this.#showHint('');
    const startInfo = this.getStartInfo();
    const opts = {
      x: startInfo.x,
      y: startInfo.y,
      angle: startInfo.angle,
      controlType: 'KEYS',
      width: carConfig.width,
      height: carConfig.height,
      maxSpeed: carConfig.maxSpeed,
      acceleration: carConfig.acceleration,
      friction: carConfig.friction,
      hiddenLayers: carConfig.hiddenLayers,
      physicsModel: carConfig.physicsModel ?? 'arcade',
      sensor: {
        rayCount: carConfig.sensor.rayCount,
        raySpread: carConfig.sensor.raySpread,
        rayLength: carConfig.sensor.rayLength,
        rayOffset: carConfig.sensor.rayOffset,
        stateAware: carConfig.sensor.stateAware ?? false,
      },
    };

    this.#car = new CarClass(opts);
    if (savedInfo) {
      const brainLoaded = this.#tryLoadBrain(savedInfo);
      this.#brainWasLoaded = brainLoaded;
      this.#setStatus(
        brainLoaded
          ? 'Brain: loaded from save'
          : 'Brain: fresh (config changed, brain reset)',
      );
    } else {
      this.#setStatus('Brain: fresh');
    }

    this.#car.setLearningFromHuman(true);
    this.#car.setLearningRate(this.#panel.learningRate);
    this.#car.setCallbacks({ onDamaged: () => this.#onCrash() });
    this.#panel.setLearningState(true);
    this.#keyboardManager?.setToggleActive('keyLearn', true);
    // A new car starts in the driver's hands: do not go on saying otherwise.
    this.#keyboardManager?.setToggleActive('keyAutopilot', false);

    // Mirror the applied config into the inline Car Config section and mark the
    // brain as not-yet-saved (the periodic auto-save flips the dot to green).
    this.#panel.setCarSettings(carConfig);
    this.#runningCarConfig = this.#panel.getCarSettings();
    this.#panel.setCarConfigPending(false);
    this.#panel.setSaveState(false);

    this.#snapCameraToStart();
    this.setPaused(false);
  }

  /** Brains saved before the larger default cannot hold a long lesson. */
  #warnOfSmallBrain(): void {
    const neurons = this.#car?.brain?.levels[0].outputs.length ?? 0;
    if (neurons >= HUMAN_TRAINING_HIDDEN_LAYERS[0]) return;
    this.#showHint(
      `This saved brain is small (${neurons} neurons). “New brain” makes one that learns better.`,
    );
  }

  #onConfigCancel(context: 'entry' | 'new-brain'): void {
    if (context === 'entry' && !this.#car) {
      this.#applyConfigAndCreateCar(this.#defaultCarInfo(), null);
    }
  }

  /**
   * Give the new car the saved brain, if that has the same layers. The car was
   * built with a random brain of the shape its config asks for (rays, state
   * aware, hidden layers), so the two brains are compared.
   */
  #tryLoadBrain(savedInfo: CarInfo): boolean {
    const car = this.#car;
    const savedBrain = CarBrainAdapter.deserialize(savedInfo.brain);
    if (!car || !savedBrain || !brainsCompatible(savedBrain, car.brain)) {
      return false;
    }
    car.adoptBrain(savedBrain);
    return true;
  }

  #defaultCarInfo(): CarInfo {
    const isSimpleMode = this.#mode === 'simple';
    return {
      maxSpeed: isSimpleMode ? 3.5 : DEFAULT_CAR_CONFIG.maxSpeed,
      acceleration: isSimpleMode ? 0.2 : DEFAULT_CAR_CONFIG.acceleration,
      friction: isSimpleMode ? 0.05 : DEFAULT_CAR_CONFIG.friction,
      width: isSimpleMode ? 30 : DEFAULT_CAR_CONFIG.width,
      height: isSimpleMode ? 50 : DEFAULT_CAR_CONFIG.height,
      hiddenLayers: [...HUMAN_TRAINING_HIDDEN_LAYERS],
      physicsModel: isSimpleMode ? 'arcade' : 'realistic',
      sensor: {
        rayCount: DEFAULT_CAR_CONFIG.sensor.rayCount,
        rayLength: DEFAULT_CAR_CONFIG.sensor.rayLength,
        raySpread: DEFAULT_CAR_CONFIG.sensor.raySpread,
        rayOffset: DEFAULT_CAR_CONFIG.sensor.rayOffset,
        stateAware: false,
      },
    };
  }

  getStartInfo(): StartInfo {
    return getWorldStartInfo(this.world);
  }

  updateRoadBorders(): void {
    if (!this.world) return;
    this.roadBorders = buildRoadBorders(this.world);
  }

  #rebuildGrid(): void {
    this.#borderGrid.build((this.roadBorders ?? []) as GridSegment[]);
    if (this.world) {
      this.#trafficGrid.rebuild(buildTrafficControls(this.world));
    } else {
      this.#trafficGrid.rebuild([]);
    }
  }

  #snapCameraToStart(): void {
    if (this.camera) {
      this.camera.simpleMove(this.getStartInfo());
    }
  }

  protected update(): void {
    if (!this.#car || !this.world || !this.viewport || !this.roadBorders)
      return;

    // One world step per simulation step (traffic-light clock; a no-op for
    // the simple road).
    this.world.update();

    if (this.#mode === 'simple') {
      const simpleWorld = this.world as SimpleWorld;
      updateSimpleTraffic(
        this.#simpleState,
        this.#car,
        simpleWorld,
        this.roadBorders,
        this.getStartInfo(),
      );
      updateSimpleCars(
        [this.#car],
        this.#simpleState,
        this.roadBorders,
        false,
        this.#car,
        0,
      );
      this.viewport.offset.x = -simpleWorld.getCenter();
      this.viewport.offset.y = -this.#car.y;
    } else {
      const borders = queryBordersNearCar(this.#borderGrid, this.#car);
      const trafficControls = this.#car.sensor?.stateAware
        ? queryTrafficControlsNearCar(this.#trafficGrid, this.#car)
        : [];
      this.#car.update(borders, trafficControls, []);
      this.viewport.offset.x = -this.#car.x;
      this.viewport.offset.y = -this.#car.y;
    }

    if (this.camera) {
      this.camera.move(this.#car);
    }

    this.#updateAccuracy();
    this.#updateTeaching(this.#car);

    // Count only frames where the brain actually trained (a novel/decision
    // frame that changed weights, including DAgger corrections in autopilot) —
    // not every idle frame just because learning is enabled.
    if (this.#car.brainChangedThisFrame) {
      this.#trainingFrames++;
    }

    this.#panel.setSpeed(pxPerFrameToKmh(Math.abs(this.#car.speed)));
    this.#panel.setWeightChangePulse(this.#car.brainChangedThisFrame);
    this.#panel.setTrainingFrames(this.#trainingFrames);

    // A weight change means the live brain now differs from what is persisted;
    // flag the Storage dot orange until the next auto-save (or manual Save).
    if (this.#car.brainChangedThisFrame) {
      this.#panel.setSaveState(false);
    }

    this.#brainInspectorCounter++;
    if (this.#brainInspectorCounter >= this.#BRAIN_INSPECTOR_INTERVAL) {
      this.#updateBrainInspector();
      this.#brainInspectorCounter = 0;
    }

    this.#brainAutoSave.tick();
  }

  #setLearning(enabled: boolean): void {
    this.#car?.setLearningFromHuman(enabled);
    this.#panel.setLearningState(enabled);
  }

  /** The keyboard manager owns the state, because P changes it too. */
  #askAutopilot(enabled: boolean): void {
    if (this.#keyboardManager) {
      this.#keyboardManager.setToggleActive('keyAutopilot', enabled);
    } else {
      this.#setAutopilot(enabled);
    }
  }

  #updateTeaching(car: CarClass): void {
    const human = (car.controls as Controls).humanControls;
    const isReady = this.#progress.update({
      autopilot: car.autopilot,
      correcting: car.correcting,
      learning: car.learningFromHuman,
      driving: human.forward || human.left || human.right || human.reverse,
      moving: Math.abs(car.speed) > 0.1,
    });
    // A crash in this frame has already moved the car back.
    this.#rewind.record(car);
    if (isReady) {
      this.#askAutopilot(true);
      this.#showHint('Good. Let go of the keys and watch it drive.');
    }
    if (this.#hintFrames > 0 && --this.#hintFrames === 0) this.#hint = '';
    this.#panel.setTeaching({
      step: this.#progress.step,
      shown: this.#progress.shown,
      soloSeconds: this.#progress.soloSeconds,
      bestSoloSeconds: this.#progress.bestSoloSeconds,
      hint: this.#hint,
    });
  }

  #showHint(text: string): void {
    this.#hint = text;
    this.#hintFrames = text ? HINT_FRAMES : 0;
  }

  #setAutopilot(enabled: boolean): void {
    this.#car?.setAutopilot(enabled);
    this.#panel.setAutopilotActive(enabled);
    this.#accuracyTracker.resetWindow();
  }

  #updateAccuracy(): void {
    if (!this.#car) return;
    // Compare the brain's prediction against what the HUMAN wants — the raw key
    // holds, not the effective controls (which the brain drives in autopilot).
    // This keeps accuracy meaningful both when driving manually and when
    // correcting the brain during autopilot (DAgger).
    const update = this.#accuracyTracker.update({
      damaged: this.#car.damaged,
      human: (this.#car.controls as Controls).humanControls,
      brain: this.#car.lastBrainOutput,
    });
    // Idle frame: leave the panel's numbers frozen.
    if (!update) return;
    this.#panel.setAccuracy(update.match, update.pct);
    this.#panel.setPerChannelAccuracy(update.perChannel);
  }

  #updateBrainInspector(): void {
    if (!this.#car?.brain) return;
    const nn = this.#car.brain;
    this.#panel.setBrainInfo(
      nn.levels.map((level) => ({
        inputCount: level.inputs.length,
        outputCount: level.outputs.length,
        biases: level.biases,
        weights: level.weights,
      })),
    );
  }

  protected draw(time: number): void {
    // Size the canvas layout first so the game canvas has a valid width even
    // before the car/world are ready. (While the config modal is open the
    // shell sizes the layout itself and does not call draw().)
    this.resizeLayout();

    if (!this.#car || !this.world || !this.viewport || !this.roadBorders)
      return;

    this.viewport.reset();

    if (this.mapShown) this.#drawMap();

    this.drawNetworkVisualizer(
      time,
      this.#car.brain,
      this.#car.sensor?.stateAware,
      this.#accuracyTracker.currentMatch,
    );

    if (this.miniMap) {
      this.miniMap.draw({
        viewPoint: scale(this.viewport.getOffset(), -1),
        cars: [this.#car],
        mainViewportZoom: this.viewport.zoom,
      });
    }

    if (this.cameraShown && this.camera) {
      this.camera.render(this.cameraCtx, this.world, {
        keyCar: this.#car,
        bestCar: this.#car,
        cars: [this.#car],
        showTrees: this.worldLayers.trees,
        showBuildings: this.worldLayers.buildings,
        traffic:
          this.#mode === 'simple' ? this.#simpleState.traffic : undefined,
      });
    }
  }

  /** The world or the simple road, its traffic and the car on the map. */
  #drawMap(): void {
    if (!this.#car || !this.world || !this.viewport) return;
    if (this.#mode === 'world') {
      const viewPoint = scale(this.viewport.getOffset(), -1);
      this.world.draw(this.gameCtx, {
        viewPoint,
        showStartMarkings: false,
        layers: this.worldLayers,
        screenBounds: this.viewport.getVisibleBounds(),
        renderRadius: this.viewport.getRenderRadius(),
      });
      this.drawScale();
    } else {
      const simpleWorld = this.world as SimpleWorld;
      simpleWorld.draw(this.gameCtx, { viewPoint: new Point(0, 0) });
      this.drawScale();

      const viewportTop =
        -this.viewport.offset.y -
        this.gameCanvas.height * 0.5 * this.viewport.zoom;
      const viewportBottom =
        -this.viewport.offset.y +
        this.gameCanvas.height * 0.5 * this.viewport.zoom;
      for (let i = 0; i < this.#simpleState.traffic.length; i++) {
        const car = this.#simpleState.traffic[i];
        if (car.y > viewportTop - 100 && car.y < viewportBottom + 100) {
          drawCar(this.gameCtx, car.toDrawData(), {});
        }
      }
    }

    drawCar(this.gameCtx, this.#car.toDrawData(), {
      showSensor: true,
      showMask: true,
    });
  }

  protected override onPausedRender(): void {
    // No-op — keep the last visualizer frame
  }

  #regenTraffic(): void {
    if (this.#mode !== 'simple' || !this.world) return;
    const simpleWorld = this.world as SimpleWorld;
    const startInfo = this.getStartInfo();
    this.#simpleState.traffic = generateInitialTraffic(
      (lane) => simpleWorld.getLaneCenter(lane),
      startInfo.angle,
    );
    this.#simpleState.lastGeneratedTrafficY =
      SIMPLE_MODE_CONFIG.initialTrafficY;
  }

  /**
   * After a crash the car goes on from a few seconds earlier, where the person
   * can show it the way. On the simple road it starts over: the traffic has
   * moved on since.
   */
  #onCrash(): void {
    const car = this.#car;
    if (!car) return;
    this.#brainAutoSave.saveNow();
    car.forgetCrash();
    this.#progress.endSolo();
    const pose = this.#mode === 'world' ? this.#rewind.afterCrash() : null;
    if (pose) {
      car.respawn(pose);
      this.#showHint(
        car.autopilot
          ? 'It crashed here. Now steer it past this spot with the arrow keys.'
          : 'Crash. You are back a few seconds; the crash is not learned.',
      );
    } else {
      car.respawn(this.getStartInfo());
      this.#showHint('Crash. The car is back at the start.');
    }
    this.#centerOnCar();
    this.#regenTraffic();
    this.#accuracyTracker.resetWindow();
  }

  #centerOnCar(): void {
    if (!this.#car || !this.viewport) return;
    this.viewport.offset.x = -this.#car.x;
    this.viewport.offset.y = -this.#car.y;
  }

  /** Storage refused the brain write: show it, and log once per failure run. */
  #onBrainSaveFailed(error: unknown): void {
    this.#panel.setSaveState(false);
    this.#setStatus('Brain: NOT saved — browser storage is full', true);
    if (!this.#brainSaveFailed) {
      console.warn('Could not save the trained brain to localStorage:', error);
    }
    this.#brainSaveFailed = true;
  }

  /** Back to the start with the same brain. */
  #restartDrive(): void {
    this.#car?.respawn(this.getStartInfo());
    this.#rewind.reset();
    this.#progress.endSolo();
    this.#centerOnCar();
    this.#snapCameraToStart();
    this.#regenTraffic();
    this.#accuracyTracker.resetWindow();
    this.#trainingFrames = 0;
  }

  #wirePanel(): void {
    const panel = this.#panel;
    panel.setLearningRateChangeListener((v) => {
      this.#car?.setLearningRate(v);
    });
    panel.setCarParamsChangedListener(() => {
      this.#syncCarPending();
    });
    panel.setCarConfigApplyListener(() => this.#applyInlineConfig());
    panel.setCarConfigUndoListener(() => {
      if (this.#runningCarConfig) panel.setCarSettings(this.#runningCarConfig);
      this.#syncCarPending();
    });
    // The keyboard manager owns both states, because L and P change them too.
    panel.setLearningListener((on) =>
      this.#keyboardManager?.setToggleActive('keyLearn', on),
    );
    panel.setAutopilotListener((on) => this.#askAutopilot(on));
    panel.setSaveListener(() => {
      if (this.#brainAutoSave.saveNow()) this.#setStatus('Brain: saved');
    });
    panel.setClearListener(() => {
      remove(HUMAN_TRAINED_CAR_KEY);
      this.#setStatus('Brain: not saved (cleared)', true);
      this.#panel.setSaveState(false);
    });
    panel.setDownloadListener(() => {
      if (this.#car) downloadCarFiles([{ car: this.#car, poolPosition: 0 }]);
    });
    panel.setNewBrainListener(() => {
      this.#openConfigModal('new-brain');
    });
    panel.setRestartDriveListener(() => this.#restartDrive());
  }

  #setStatus(text: string, saysUnsaved = false): void {
    this.#statusSaysUnsaved = saysUnsaved;
    this.#panel.setStatus(text);
  }

  /** An edited car waits in the form until the user rebuilds the car. */
  #syncCarPending(): void {
    this.#panel.setCarConfigPending(
      JSON.stringify(this.#panel.getCarSettings()) !==
        JSON.stringify(this.#runningCarConfig),
    );
  }

  // Rebuild the car from the inline Car Config edits, preserving the live brain
  // when the network topology (rays / state-aware / hidden layers) is unchanged
  // and starting a fresh brain otherwise.
  #applyInlineConfig(): void {
    const cfg = this.#panel.getCarSettings();
    if (!cfg) return;
    const currentInfo = this.#car ? this.#car.toInfo() : null;
    this.#applyConfigAndCreateCar(cfg, currentInfo);
  }

  #initPauseToggleClicks(): void {
    const toggle = (e: MouseEvent) => {
      if (e.button !== 0) return;
      this.togglePause();
    };
    this.gameCanvas.addEventListener('click', toggle);
    this.cameraCanvas.addEventListener('click', toggle);
  }

  #initKeyboardManager(): void {
    const toolbar = optionalElement(
      'shortcuts-toolbar',
      ShortcutsToolbarElement,
    );
    if (!toolbar) return;
    this.#keyboardManager = new KeyboardManager(toolbar);
    this.#keyboardManager.setBindings([
      {
        id: 'keyLearn',
        key: 'l',
        label: 'L',
        title:
          'L \u2014 Toggle learning on/off (when off, driving does not train the brain)',
        group: 'Training',
        kind: 'toggle',
        latchOnly: true,
        toggle: {
          onActivate: () => this.#setLearning(true),
          onDeactivate: () => this.#setLearning(false),
        },
      },
      {
        id: 'keyAutopilot',
        key: 'p',
        label: 'P',
        title:
          'P \u2014 The car drives itself, or you show it how. While it drives, a drive key corrects it.',
        group: 'Training',
        kind: 'toggle',
        latchOnly: true,
        toggle: {
          onActivate: () => this.#setAutopilot(true),
          onDeactivate: () => this.#setAutopilot(false),
        },
      },
      ...driveKeyBindings(),
      // Shared Ctrl / Shift zoom-modifier indicators. Simple mode is a flat,
      // vertically-scrolling road where fine-zoom framing is not useful, so the
      // Shift key is hidden there.
      ...zoomViewBindings(this.#mode !== 'simple'),
      visualizerDensityBinding(() => this.networkVisualizer.toggleDensity()),
    ]);
  }
}
