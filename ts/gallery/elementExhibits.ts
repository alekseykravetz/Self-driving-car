import { DEFAULT_CAR_CONFIG } from '../car/config.js';
import type { ShortcutDef } from '../input/types.js';
import { PreviewSimulatorEngine } from '../landing/previewSimulatorEngine.js';
import { StoreManager } from '../store/storeManager.js';
import { html, trustedHtml } from '../ui/atoms/html.js';
import { showPageError } from '../ui/atoms/pageError.js';
import { AnimationLoopToolbarElement } from '../ui/molecules/animationLoopToolbar.js';
import { EditorToolbarElement } from '../ui/molecules/editorToolbar.js';
import { GenerationProgressElement } from '../ui/molecules/generationProgress.js';
import { LayoutToolbarElement } from '../ui/molecules/layoutToolbar.js';
import {
  numInputRowHtml,
  wireNumInputRows,
} from '../ui/molecules/numInputRow.js';
import { PhoneNavElement } from '../ui/molecules/phoneNav.js';
import { PreviewSimulatorElement } from '../ui/molecules/previewSimulator.js';
import { ShortcutsToolbarElement } from '../ui/molecules/shortcutsToolbar.js';
import { TimeChartElement } from '../ui/molecules/timeChart.js';
import { WorldLayersToolbarElement } from '../ui/molecules/worldLayersToolbar.js';
import { HumanTrainingConfigModalElement } from '../ui/organisms/humanTrainingConfigModal.js';
import { HumanTrainingPanelElement } from '../ui/organisms/humanTrainingPanel.js';
import { RushHourPanelElement } from '../ui/organisms/rushHourPanel.js';
import { StorePanelElement } from '../ui/organisms/storePanel.js';
import { TrafficPanelElement } from '../ui/organisms/trafficPanel.js';
import { TrainingInitModalElement } from '../ui/organisms/trainingInitModal.js';
import { TrainingPanelElement } from '../ui/organisms/trainingPanel.js';
import { WorldEditorPanelElement } from '../ui/organisms/worldEditorPanel.js';
import { WorldSetupElement } from '../ui/organisms/worldSetup.js';
import type { Exhibit } from './exhibit.js';
import { addSample } from './sample.js';

/** Put `element` in the stage inside a box of the given layout class. */
function place<T extends HTMLElement>(
  stage: HTMLElement,
  element: T,
  className: string,
): T {
  const box = document.createElement('div');
  box.className = className;
  box.append(element);
  stage.append(box);
  return element;
}

/** Cars on the road from 8:00 to 8:30, one point a minute. */
const SAMPLE_MORNING = Array.from({ length: 31 }, (_, minute) => ({
  time: 8 * 3600 + minute * 60,
  value: Math.round(3300 * Math.sin((minute / 30) * 1.4) ** 2),
}));

/** A button under a dialog that shows it again after it was closed. */
function addReopenButton(stage: HTMLElement, open: () => void): void {
  const block = addSample(
    stage,
    html`<button class="btn-sm" data-role="reopen">Open the dialog</button>`,
    'gallery-column',
  );
  block.addEventListener('click', open);
}

const SAMPLE_SHORTCUTS: ShortcutDef[] = [
  {
    id: 'sbGraph',
    label: 'S',
    title: 'Add point',
    group: 'Graph',
    kind: 'momentary',
  },
  {
    id: 'sbErase',
    label: 'E',
    title: 'Erase',
    group: 'Graph',
    kind: 'momentary',
  },
  {
    id: 'sbOneWay',
    label: 'O',
    title: 'One-way',
    group: 'Graph',
    kind: 'toggle',
  },
  {
    id: 'sbVis',
    label: 'V',
    title: 'Visualizer density',
    group: 'View',
    kind: 'momentary',
  },
  {
    id: 'sbGreen',
    label: 'G',
    title: 'All lights green',
    group: 'Traffic',
    kind: 'toggle',
  },
  {
    id: 'sbCtrl',
    label: 'Ctrl',
    title: 'Hold to zoom',
    group: 'View',
    kind: 'display',
    display: true,
    keys: ['Control'],
  },
];

const MOLECULES: Exhibit[] = [
  {
    id: 'shortcuts-toolbar',
    group: 'Molecules',
    title: 'Shortcuts toolbar',
    tag: 'shortcuts-toolbar',
    backdrop: 'canvas',
    note: 'A view of the page shortcuts: the KeyboardManager calls flash() and setActive() to mirror the keys. The O toggle is shown latched; hold Ctrl to light its display key.',
    mount(stage) {
      const toolbar = place(
        stage,
        new ShortcutsToolbarElement(),
        'tool-menu tool-menu-body',
      );
      toolbar.setShortcuts(SAMPLE_SHORTCUTS);
      toolbar.setActive('sbOneWay', true);
      toolbar.setToggleListener((id) => toolbar.flash(id));
    },
  },
  {
    id: 'editor-toolbar',
    group: 'Molecules',
    title: 'Editor toolbar',
    tag: 'editor-toolbar',
    backdrop: 'canvas',
    note: 'The world editor’s tools with their names, and a line that says what the pointer does with the active one.',
    mount(stage) {
      place(stage, new EditorToolbarElement(), 'gallery-float');
    },
  },
  {
    id: 'time-chart',
    group: 'Molecules',
    title: 'Time chart',
    tag: 'time-chart',
    note: 'One number over the hours of a day. Move the mouse or a finger along it, or use the arrow keys, to read a point; otherwise it names the highest one.',
    mount(stage) {
      const chart = new TimeChartElement();
      chart.setAttribute('label', 'Cars on the road');
      place(stage, chart, 'gallery-panel');
      chart.setPoints(SAMPLE_MORNING, 8 * 3600, 9 * 3600);
    },
  },
  {
    id: 'phone-nav',
    group: 'Molecules',
    title: 'Phone navigation',
    tag: 'phone-nav',
    backdrop: 'canvas',
    note: 'The bottom of an app page on a phone. The green button acts at once; the others open a sheet and stay marked while it is open.',
    mount(stage) {
      const nav = place(stage, new PhoneNavElement(), 'gallery-float');
      nav.setItems([
        { id: 'train', icon: 'graduation', label: 'Train' },
        { id: 'next', icon: 'dna', label: 'Next gen', primary: true },
        { id: 'tools', icon: 'gear', label: 'Tools' },
      ]);
      nav.setSelected('train');
      nav.setSelectListener((id) => nav.setSelected(id));
    },
  },
  {
    id: 'layout-toolbar',
    group: 'Molecules',
    title: 'Layout toolbar',
    tag: 'layout-toolbar',
    backdrop: 'canvas',
    note: 'Switches the big and small views and toggles the 3D view, the network visualizer and the mini-map. On the training page a side-panel switch takes the place of the visualizer’s.',
    mount(stage) {
      place(stage, new LayoutToolbarElement(), 'tool-menu tool-menu-body');
    },
  },
  {
    id: 'animation-loop-toolbar',
    group: 'Molecules',
    title: 'Animation loop toolbar',
    tag: 'animation-loop-toolbar',
    backdrop: 'canvas',
    note: 'A view of the frame-loop state the simulator shell owns: pause, the elapsed time and the frame rate. Here a stand-in answers its clicks.',
    mount(stage) {
      const toolbar = place(
        stage,
        new AnimationLoopToolbarElement(),
        'gallery-bar-surface',
      );
      let paused = false;
      toolbar.setPauseToggleListener(() => {
        paused = !paused;
        toolbar.setPaused(paused);
      });
      toolbar.setRenderIntervalListener((interval) =>
        toolbar.setRenderInterval(interval),
      );
      toolbar.setResetTimeListener(() => toolbar.setElapsedFrames(0));
      toolbar.setElapsedFrames(60 * 83);
    },
  },
  {
    id: 'world-layers-toolbar',
    group: 'Molecules',
    title: 'World layers toolbar',
    tag: 'world-layers-toolbar',
    backdrop: 'canvas',
    note: 'Visibility of each world layer (roads, markings, corridors, item bases, trees, buildings), the auto-regenerate toggle and the traffic heatmap.',
    mount(stage) {
      place(stage, new WorldLayersToolbarElement(), 'tool-menu tool-menu-body');
    },
  },
  {
    id: 'num-input-row',
    group: 'Molecules',
    title: 'Number input row',
    note: 'Built by numInputRowHtml() and wired by wireNumInputRows(): the buttons step the value within min and max and fire a change event.',
    mount(stage) {
      const box = addSample(
        stage,
        // Static options, so the markup is a constant of this codebase.
        trustedHtml(
          numInputRowHtml({
            id: 'galleryCars',
            label: 'Population',
            icon: 'car',
            min: 1,
            max: 500,
            step: 10,
            value: 60,
          }) +
            numInputRowHtml({
              id: 'gallerySpeed',
              label: 'Max speed',
              icon: 'rocket',
              min: 1,
              max: 20,
              step: 0.5,
              value: 6,
            }),
        ),
        'gallery-column',
      );
      wireNumInputRows(box);
    },
  },
  {
    id: 'generation-progress',
    group: 'Molecules',
    title: 'Generation progress',
    tag: 'generation-progress',
    backdrop: 'canvas',
    note: 'The overlay shown while an OSM import or “Regenerate items” runs in time slices. Shown mid-run.',
    mount(stage) {
      const overlay = new GenerationProgressElement();
      stage.append(overlay);
      overlay.start('Importing OSM map…');
      overlay.update({
        stage: 'buildings',
        label: 'Placing buildings…',
        fraction: 0.62,
      });
    },
  },
  {
    id: 'preview-simulator',
    group: 'Molecules',
    title: 'Preview simulator',
    tag: 'preview-simulator',
    note: 'The landing page’s live showcase: trained cars driving a bundled world on their own. The element is a canvas shell; the page supplies the engine and calls activate().',
    mount(stage) {
      const preview = new PreviewSimulatorElement();
      preview.className = 'gallery-preview';
      preview.setEngineFactory(
        (canvas) => new PreviewSimulatorEngine({ canvas, paused: false }),
      );
      stage.append(preview);
      void preview
        .activate()
        .catch((error: unknown) =>
          showPageError('The preview could not start.', error),
        );
      return () => preview.deactivate();
    },
  },
];

const ORGANISMS: Exhibit[] = [
  {
    id: 'world-setup',
    group: 'Organisms',
    title: 'World setup (tool rail)',
    tag: 'world-setup',
    backdrop: 'canvas',
    note: 'The frame of a page’s controls: the world and car pickers, the tool rail with its menus and the playback bar, filled with the page’s other toolbars, and with the world editor’s storage actions shown. “Hide controls” leaves only the bar, with a sample action in it. The pickers list the real store: a pick here changes the active world or cars of the other pages.',
    mount(stage) {
      const setup = new WorldSetupElement();
      const layers = new WorldLayersToolbarElement();
      const view = new LayoutToolbarElement();
      const keys = new ShortcutsToolbarElement();
      const playback = new AnimationLoopToolbarElement();
      for (const [slot, toolbar] of Object.entries({
        layers,
        view,
        keys,
        playback,
      })) {
        toolbar.dataset.slot = slot;
        setup.append(toolbar);
      }
      place(stage, setup, 'gallery-frame');
      keys.setShortcuts(SAMPLE_SHORTCUTS);
      setup.setControlsHiddenListener(() => {});
      setup.setQuickAction('dna', 'Next gen');
      setup.setQuickActionListener(() => {});
      void StoreManager.init()
        .then(() => {
          if (!setup.isConnected) return;
          setup.showWorldEditorActions();
          setup.configureSelectors({ carMode: 'multi' });
        })
        .catch((error: unknown) =>
          showPageError('The store could not be loaded.', error),
        );
    },
  },
  {
    id: 'training-panel',
    group: 'Organisms',
    title: 'Training panel',
    tag: 'training-panel',
    note: 'The genetic-training side panel: statistics, the Train, Brain and Car tabs, and the actions. A view — the simulator feeds it; here it shows sample statistics, its buttons report to nobody, and the Brain tab is empty because the network canvas belongs to the page.',
    mount(stage) {
      const panel = place(stage, new TrainingPanelElement(), 'gallery-panel');
      panel.renderStats({
        iteration: 12,
        alive: 37,
        dead: 60,
        frozen: 3,
        maxDistance: 18400,
        bestSpeed: 5.2,
      });
      panel.renderPool({
        rows: [
          { name: 'Car 14', speed: 5.2, fitness: 18400 },
          { name: 'Car 3', speed: 4.8, fitness: 17250 },
          { name: 'Car 51', speed: 4.1, fitness: 15900 },
        ],
        storedPool: null,
        poolSize: 3,
        carConfig: panel.getCarSettings(),
      });
    },
  },
  {
    id: 'traffic-panel',
    group: 'Organisms',
    title: 'Traffic panel',
    tag: 'traffic-panel',
    note: 'The Live Traffic side panel: statistics, the Spawn, Cars and Brain tabs, and the actions. Shown empty: no car has been placed.',
    mount(stage) {
      place(stage, new TrafficPanelElement(), 'gallery-panel');
    },
  },
  {
    id: 'rush-hour-panel',
    group: 'Organisms',
    title: 'Rush Hour panel',
    tag: 'rush-hour-panel',
    note: 'The Rush Hour side panel: the city clock and the counters, the settings of the morning, the closed roads, the jams and a comparison with a kept run, the colours of the cars, the speed of time and the actions. Shown with sample counts, paused in the middle of a run.',
    mount(stage) {
      const panel = place(stage, new RushHourPanelElement(), 'gallery-panel');
      panel.setPlan(9226, 9, 121, null);
      panel.setSpeed(10);
      panel.setState('paused');
      panel.setCounts({
        time: 8.5 * 3600,
        total: 9226,
        driving: 3286,
        waiting: 29,
        arrived: 2542,
        freed: 0,
      });
      const sample = {
        link: 0,
        point: { x: 0, y: 0 },
        crossStreet: undefined,
        longestQueue: 1080,
        longestQueueAt: 8.4 * 3600,
      };
      panel.setPlaces(
        [
          {
            ...sample,
            street: 'Harbour Street',
            crossStreet: 'Station Road',
            cause: 'light',
            lostSeconds: 236 * 3600,
          },
          {
            ...sample,
            street: 'Ring Road',
            cause: 'narrow',
            lostSeconds: 5.5 * 3600,
          },
        ],
        0,
      );
      panel.setOverlay('speed');
      panel.setExits([
        { name: 'Harbour Street', cars: 6126 },
        { name: undefined, cars: 3100 },
      ]);
      panel.setClosedRoads(['Station Road']);
      const { settings } = panel;
      const kept = {
        cars: 9226,
        lostSeconds: 640 * 3600,
        lostPerCar: 250,
        mostDriving: 3286,
        arrived: 2542,
        lastArrivalAt: null,
      };
      panel.setKeptRun({
        settings: { ...settings, closedRoads: [] },
        current: { ...settings, closedRoads: [0] },
        comparison: {
          until: 8.5 * 3600,
          kept,
          current: { ...kept, lostSeconds: 800 * 3600, lostPerCar: 312 },
          change: new Float32Array(),
        },
      });
      const history = SAMPLE_MORNING.map(({ time, value }) => ({
        time,
        driving: value,
      }));
      panel.setHistory(
        history,
        history.map(({ time, driving }) => ({ time, driving: driving * 0.8 })),
      );
    },
  },
  {
    id: 'human-training-panel',
    group: 'Organisms',
    title: 'Human training panel',
    tag: 'human-training-panel',
    note: 'The human-backpropagation panel: statistics, the Learn, Brain and Car tabs, and the actions. Shown with sample readings; the network canvas belongs to the page.',
    mount(stage) {
      const panel = place(
        stage,
        new HumanTrainingPanelElement(),
        'gallery-panel',
      );
      panel.setSaveState(true);
      panel.setStatus('Learning from your driving');
      panel.setSpeed(42);
      panel.setLearningState(true);
      panel.setTrainingFrames(1280);
      panel.setAccuracy([true, false, true, null], 72);
      panel.setPerChannelAccuracy([91, 64, 70, null]);
      panel.setBrainInfo([
        {
          inputCount: 3,
          outputCount: 2,
          biases: [0.12, -0.4],
          weights: [
            [0.5, -0.25],
            [-0.8, 0.33],
            [0.05, 0.9],
          ],
        },
      ]);
    },
  },
  {
    id: 'store-panel',
    group: 'Organisms',
    title: 'Store panel',
    tag: 'store-panel',
    note: 'The landing page’s browser of bundled worlds and cars and of what this browser has stored. It is the real store: Delete here deletes.',
    mount(stage) {
      place(stage, new StorePanelElement(), 'gallery-wide');
    },
  },
  {
    id: 'world-editor-panel',
    group: 'Organisms',
    title: 'World editor panel',
    tag: 'world-editor-panel',
    note: 'The world editor’s side panel: what the next road is like, or the road that was clicked with Inspect. Tabs Road and Names.',
    mount(stage) {
      place(stage, new WorldEditorPanelElement(), 'gallery-panel');
    },
  },
  {
    id: 'training-init-modal',
    group: 'Organisms',
    title: 'Training start dialog',
    tag: 'training-init-modal',
    note: 'The blocking dialog shown before training starts: the brain source, the training parameters and the car config.',
    mount(stage) {
      const modal = new TrainingInitModalElement();
      stage.append(modal);
      const open = (): void =>
        modal.open({
          context: 'entry',
          isWorldMode: true,
          defaults: {
            carCount: 100,
            poolSize: 10,
            mutationRate: 0.1,
            idleRange: 200,
            carConfig: DEFAULT_CAR_CONFIG,
          },
          onStart: () => {},
          onCancel: () => {},
        });
      addReopenButton(stage, open);
      open();
    },
  },
  {
    id: 'human-training-config-modal',
    group: 'Organisms',
    title: 'Human training start dialog',
    tag: 'human-training-config-modal',
    note: 'The dialog that sets the car config of a human-backpropagation session, on entry and for “New brain”.',
    mount(stage) {
      const modal = new HumanTrainingConfigModalElement();
      stage.append(modal);
      const open = (): void =>
        modal.open({
          defaults: DEFAULT_CAR_CONFIG,
          lockedToSavedBrain: false,
          onStart: () => {},
          onCancel: () => {},
        });
      addReopenButton(stage, open);
      open();
    },
  },
];

/** The real custom elements of `ts/ui/`, each mounted on its own. */
export const ELEMENT_EXHIBITS: Exhibit[] = [...MOLECULES, ...ORGANISMS];
