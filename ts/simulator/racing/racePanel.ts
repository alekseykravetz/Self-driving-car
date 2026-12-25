import { WorldSetupElement } from '../../ui/organisms/worldSetup.js';
import { requireById, requireElement } from '../../ui/atoms/dom.js';
import type { UnifiedWorldEntry } from '../../store/types.js';
import type { BorderMode } from '../../simulation/types.js';
import type { TrackingMode } from '../../simulation/types.js';
import type { Car } from '../../car/car.js';
import { beep } from '../../audio/sound.js';

/** What the countdown shows, one second each. */
const COUNTDOWN = ['3', '2', '1', 'GO!'];

export class RacePanel {
  toolbarPanel: WorldSetupElement;
  statistics: HTMLElement;
  counter: HTMLElement;
  element!: HTMLElement;
  // The compact list under the map; else the large rows of the other modes.
  #orderList = false;
  #countdownTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.toolbarPanel = requireElement('world-setup', WorldSetupElement);
    this.statistics = requireById('statistics', HTMLElement);
    this.counter = requireById('counter', HTMLElement);
  }

  configureToolbar(config: {
    carMode: 'multi' | 'single';
    onWorldSelected: (entry: UnifiedWorldEntry | null) => void;
    onViewportModeChange: (mode: 'mouse' | 'touchpad') => void;
  }): void {
    this.toolbarPanel.setViewportModeListener(config.onViewportModeChange);
    this.toolbarPanel.configureSelectors({
      carMode: config.carMode,
      onWorldSelected: config.onWorldSelected,
    });
    this.toolbarPanel.hideCameraDebug();
  }

  setTrackingMode(mode: TrackingMode): void {
    this.toolbarPanel.setTrackingMode(mode);
  }

  get trackingMode(): TrackingMode {
    return this.toolbarPanel.trackingMode;
  }

  get borderMode(): BorderMode {
    return this.toolbarPanel.borderMode;
  }

  get viewportMode(): 'mouse' | 'touchpad' {
    return this.toolbarPanel.viewportMode;
  }

  createPanel(onRestart: () => void): void {
    this.element = document.createElement('div');
    this.element.id = 'racePanel';

    const restartBtn = document.createElement('button');
    restartBtn.id = 'restartRaceBtn';
    restartBtn.innerHTML = '<app-icon name="restart"></app-icon> Restart race';
    restartBtn.className = 'race-panel-btn';
    restartBtn.addEventListener('click', onRestart);

    this.element.appendChild(restartBtn);

    const toolbar =
      document.getElementById('simulatorToolbar') ?? document.body;
    toolbar.appendChild(this.element);
  }

  createStatistics(cars: Car[]): void {
    this.statistics.innerHTML = '';
    for (let i = 0; i < cars.length; i++) {
      const div = document.createElement('div');
      div.id = 'stat_' + i;
      if (!this.#orderList) {
        div.innerText = String(i);
        div.style.color = cars[i].color;
      }
      div.classList.add('stat');
      this.statistics.appendChild(div);
    }
  }

  /** Show the statistics as a list in race order. Call before the race. */
  showOrderList(): void {
    this.#orderList = true;
  }

  #updateOrderList(cars: Car[]): void {
    for (const [i, car] of cars.entries()) {
      const row = document.getElementById('stat_' + i);
      if (!row) continue;
      const time = car.finishTime
        ? `${(car.finishTime / 60).toFixed(1)} s`
        : '';
      // This runs every step; the rows change now and then.
      const shown = `${car.type}|${car.name}|${car.damaged}|${time}`;
      if (row.dataset.shown === shown) continue;
      row.dataset.shown = shown;
      row.classList.toggle('stat--player', car.type === 'KEYS');
      const part = (className: string, text: string): HTMLElement => {
        const span = document.createElement('span');
        span.className = className;
        span.textContent = text;
        return span;
      };
      const icon = (name: string): HTMLElement => {
        const el = document.createElement('app-icon');
        el.setAttribute('name', name);
        return el;
      };
      const parts = [
        part('stat-rank', String(i + 1)),
        part('stat-name', car.name ?? ''),
      ];
      if (car.damaged) parts.push(icon('skull'));
      if (time) parts.push(part('stat-time', time));
      if (i === 0) parts.unshift(icon('trophy'));
      row.replaceChildren(...parts);
    }
  }

  updateStatistics(cars: Car[]): void {
    if (this.#orderList) {
      this.#updateOrderList(cars);
      return;
    }
    for (let i = 0; i < cars.length; i++) {
      const stat = document.getElementById('stat_' + i) as HTMLElement;
      if (!stat) continue;
      stat.style.color = cars[i].type === 'AI' ? 'white' : cars[i].color;
      stat.textContent = `${i + 1}: ${cars[i].name} `;
      if (cars[i].damaged) {
        const skull = document.createElement('app-icon');
        skull.setAttribute('name', 'skull');
        stat.appendChild(skull);
      }
      stat.style.backgroundColor = cars[i].type === 'AI' ? 'black' : 'white';
      if (cars[i].finishTime) {
        const time = document.createElement('span');
        time.style.float = 'right';
        time.textContent = `${(cars[i].finishTime! / 60).toFixed(1)}s `;
        stat.appendChild(time);
      }
    }
  }

  /**
   * Count down 3, 2, 1, GO! and then call `onStarted`. A new countdown replaces
   * the running one: left alone, the old one would overwrite the new numbers
   * and start the cars before the new countdown ends.
   */
  startCounter(onStarted: () => void): void {
    clearTimeout(this.#countdownTimer);
    const show = (step: number): void => {
      this.counter.innerText = COUNTDOWN[step] ?? '';
      if (step >= COUNTDOWN.length) {
        onStarted();
        return;
      }
      beep(step === COUNTDOWN.length - 1 ? 700 : 400);
      this.#countdownTimer = setTimeout(() => show(step + 1), 1000);
    };
    show(0);
  }
}
