// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TrainingPanelElement } from '../../../ts/ui/organisms/trainingPanel.js';
import { DEFAULT_CAR_CONFIG } from '../../../ts/car/config.js';
import type { CarInfo } from '../../../ts/car/car.js';
import type { TrainingSettings } from '../../../ts/simulation/genetics/trainingSession.js';

const CAR: CarInfo = {
  ...DEFAULT_CAR_CONFIG,
  hiddenLayers: [6],
  sensor: { ...DEFAULT_CAR_CONFIG.sensor },
};

function mount(): TrainingPanelElement {
  const panel = new TrainingPanelElement();
  document.body.appendChild(panel);
  return panel;
}

function byId<T extends HTMLElement = HTMLElement>(
  root: HTMLElement,
  id: string,
): T {
  const el = root.querySelector<T>(`#${id}`);
  if (!el) throw new Error(`missing #${id}`);
  return el;
}

const input = (root: HTMLElement, id: string): HTMLInputElement =>
  byId<HTMLInputElement>(root, id);

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('<training-panel> is a view', () => {
  it('holds no population, pool or generation state', () => {
    const panel = mount();
    for (const key of [
      'cars',
      'bestCar',
      'bestPool',
      'prevPoolCars',
      'iteration',
      'maxDistancePassed',
      'idleEnabled',
      'nextGeneration',
      'newTraining',
      'initializeCars',
      'save',
      'discard',
      'configure',
    ]) {
      expect(key in panel, key).toBe(false);
    }
  });

  it('is wired on connect, with no configure step', () => {
    const panel = mount();
    const next = vi.fn();
    panel.setNextGenerationListener(next);
    byId(panel, 'nextGenBtn').click();
    expect(next).toHaveBeenCalledTimes(1);
  });
});

describe('<training-panel> reports through listeners', () => {
  it('each button calls only its own listener', () => {
    const panel = mount();
    const listeners = {
      nextGenBtn: vi.fn(),
      newTrainingBtn: vi.fn(),
      saveBtn: vi.fn(),
      discardBtn: vi.fn(),
      'stat-frozen-row': vi.fn(),
    };
    panel.setNextGenerationListener(listeners.nextGenBtn);
    panel.setNewTrainingListener(listeners.newTrainingBtn);
    panel.setSaveListener(listeners.saveBtn);
    panel.setDiscardListener(listeners.discardBtn);
    panel.setIdleToggleListener(listeners['stat-frozen-row']);

    for (const [id, listener] of Object.entries(listeners)) {
      byId(panel, id).click();
      expect(listener, id).toHaveBeenCalledTimes(1);
    }
    for (const listener of Object.values(listeners)) {
      expect(listener).toHaveBeenCalledTimes(1);
    }
  });

  it('a click with no listener set does nothing', () => {
    const panel = mount();
    for (const id of [
      'nextGenBtn',
      'newTrainingBtn',
      'saveBtn',
      'discardBtn',
    ]) {
      expect(() => byId(panel, id).click()).not.toThrow();
    }
  });

  it('typing a training parameter reports all four settings', () => {
    const panel = mount();
    const onSettings = vi.fn<(s: TrainingSettings) => void>();
    panel.setSettingsChangeListener(onSettings);

    input(panel, 'carCount').value = '40';
    input(panel, 'carCount').dispatchEvent(new Event('input'));

    expect(onSettings).toHaveBeenLastCalledWith({
      carCount: 40,
      poolSize: 1,
      mutationRate: 0.2,
      idleRange: 1000,
    });
  });

  it('every training parameter input reports', () => {
    const panel = mount();
    const onSettings = vi.fn<(s: TrainingSettings) => void>();
    panel.setSettingsChangeListener(onSettings);

    const edits: [string, string, keyof TrainingSettings, number][] = [
      ['carCount', '12', 'carCount', 12],
      ['poolCount', '3', 'poolSize', 3],
      ['threshold', '0.35', 'mutationRate', 0.35],
      ['idleRange', '2400', 'idleRange', 2400],
    ];
    for (const [id, value, key, expected] of edits) {
      input(panel, id).value = value;
      input(panel, id).dispatchEvent(new Event('change'));
      expect(onSettings.mock.calls.at(-1)?.[0][key], id).toBe(expected);
    }
    expect(onSettings).toHaveBeenCalledTimes(4);
  });

  it('a +/- button steps the input and reports the new settings', () => {
    const panel = mount();
    const onSettings = vi.fn<(s: TrainingSettings) => void>();
    panel.setSettingsChangeListener(onSettings);

    const inc = panel.querySelector<HTMLButtonElement>(
      '.num-btn-inc[data-target="poolCount"]',
    );
    if (!inc) throw new Error('missing the pool + button');
    inc.click();

    expect(input(panel, 'poolCount').value).toBe('2');
    expect(onSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({ poolSize: 2 }),
    );
  });

  it('a committed car parameter reports the whole car config', () => {
    const panel = mount();
    const onCar = vi.fn<(info: CarInfo) => void>();
    const onSettings = vi.fn();
    panel.setCarConfigChangeListener(onCar);
    panel.setSettingsChangeListener(onSettings);

    input(panel, 'carWidth').value = '44';
    input(panel, 'carWidth').dispatchEvent(new Event('change'));

    expect(onCar).toHaveBeenCalledTimes(1);
    expect(onCar.mock.calls[0][0].width).toBe(44);
    expect(onCar.mock.calls[0][0]).toEqual(panel.getCarSettings());
    expect(onSettings).not.toHaveBeenCalled();
  });

  it('offers to run or undo the car edits only while they wait', () => {
    const panel = mount();
    const apply = byId<HTMLButtonElement>(panel, 'applyCarConfigBtn');
    const undo = byId<HTMLButtonElement>(panel, 'undoCarConfigBtn');
    const tab = panel.querySelector('[data-tab="car"]')!;
    const onApply = vi.fn();
    const onUndo = vi.fn();
    panel.setCarConfigApplyListener(onApply);
    panel.setCarConfigUndoListener(onUndo);
    expect([apply.disabled, undo.disabled]).toEqual([true, true]);
    apply.click();
    expect(onApply).not.toHaveBeenCalled();

    panel.setCarConfigPending(true);
    expect(byId(panel, 'carPendingText').textContent).toBe(
      'Your changes are not running yet.',
    );
    expect(tab.classList.contains('pending')).toBe(true);
    expect(tab.getAttribute('aria-label')).toContain('not running yet');
    apply.click();
    undo.click();
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onUndo).toHaveBeenCalledTimes(1);

    panel.setCarConfigPending(false);
    expect([apply.disabled, undo.disabled]).toEqual([true, true]);
    expect(tab.classList.contains('pending')).toBe(false);
    expect(tab.getAttribute('aria-label')).toBe('Car');
  });

  it('writing values from code calls no listener', () => {
    const panel = mount();
    const onSettings = vi.fn();
    const onCar = vi.fn();
    panel.setSettingsChangeListener(onSettings);
    panel.setCarConfigChangeListener(onCar);

    panel.setTrainingParams({ carCount: 9, poolSize: 4 });
    panel.setCarSettings({ ...CAR, width: 31 });

    expect(onSettings).not.toHaveBeenCalled();
    expect(onCar).not.toHaveBeenCalled();
    expect(panel.getCarSettings().width).toBe(31);
  });
});

describe('<training-panel> settings inputs', () => {
  it('reads the template defaults', () => {
    expect(mount().getSettings()).toEqual({
      carCount: 500,
      poolSize: 1,
      mutationRate: 0.2,
      idleRange: 1000,
    });
  });

  it('setTrainingParams writes only the keys it is given', () => {
    const panel = mount();
    panel.setTrainingParams({ poolSize: 7 });
    expect(panel.getSettings()).toEqual({
      carCount: 500,
      poolSize: 7,
      mutationRate: 0.2,
      idleRange: 1000,
    });

    panel.setTrainingParams({
      carCount: 0,
      poolSize: 3,
      mutationRate: 0.5,
      idleRange: 600,
    });
    expect(panel.getSettings()).toEqual({
      carCount: 0,
      poolSize: 3,
      mutationRate: 0.5,
      idleRange: 600,
    });
  });

  it('an emptied input reads as the default; 0 cars stays 0', () => {
    const panel = mount();
    input(panel, 'carCount').value = '';
    input(panel, 'poolCount').value = 'abc';
    expect(panel.getSettings().carCount).toBe(100);
    expect(panel.getSettings().poolSize).toBe(5);

    input(panel, 'carCount').value = '0';
    expect(panel.getSettings().carCount).toBe(0);
  });
});

describe('<training-panel> renders what it is given', () => {
  it('renderStats writes the six statistics', () => {
    const panel = mount();
    panel.renderStats({
      iteration: 4,
      alive: 31,
      dead: 9,
      frozen: 2,
      maxDistance: 1400,
      bestSpeed: -3,
    });

    expect(byId(panel, 'stat-gen').textContent).toBe('4');
    expect(byId(panel, 'stat-alive').textContent).toBe('31');
    expect(byId(panel, 'stat-dead').textContent).toBe('9');
    expect(byId(panel, 'stat-frozen').textContent).toBe('2');
    expect(byId(panel, 'stat-dist').textContent).toBe('100.0 m');
    // The sign of the speed is dropped: -3 px/frame shows as 46.3 km/h.
    expect(byId(panel, 'stat-speed').textContent).toBe('46.3 km/h');
  });

  it('renderStats leaves an unchanged value alone', () => {
    const panel = mount();
    const stats = {
      iteration: 1,
      alive: 5,
      dead: 0,
      frozen: 0,
      maxDistance: 0,
      bestSpeed: 0,
    };
    panel.renderStats(stats);
    byId(panel, 'stat-alive').textContent = 'touched';
    panel.renderStats(stats);
    expect(byId(panel, 'stat-alive').textContent).toBe('touched');

    panel.renderStats({ ...stats, alive: 6 });
    expect(byId(panel, 'stat-alive').textContent).toBe('6');
  });

  it('idle is off after connect and follows setIdleEnabled', () => {
    const panel = mount();
    const row = byId(panel, 'stat-frozen-row');
    const wrap = byId(panel, 'idleRangeWrap');
    expect(row.classList.contains('disabled')).toBe(true);
    expect(wrap.style.display).toBe('none');

    panel.setIdleEnabled(true);
    expect(row.classList.contains('disabled')).toBe(false);
    expect(wrap.style.display).toBe('');

    panel.setIdleEnabled(false);
    expect(row.classList.contains('disabled')).toBe(true);
  });

  it('clicking the idle row changes nothing by itself', () => {
    const panel = mount();
    byId(panel, 'stat-frozen-row').click();
    expect(byId(panel, 'stat-frozen-row').classList.contains('disabled')).toBe(
      true,
    );
  });

  it('renderPool writes one row per pool car, reusing the rows', () => {
    const panel = mount();
    const view = {
      storedPool: null,
      poolSize: 2,
      carConfig: CAR,
    };
    panel.renderPool({
      ...view,
      rows: [
        { name: '7', speed: 0, fitness: 1400 },
        { name: '', speed: 0, fitness: 700 },
      ],
    });

    const body = byId(panel, 'poolTableBody');
    const cells = (row: number): (string | null)[] =>
      [...body.children[row].children].map((td) => td.textContent);
    expect(body.children).toHaveLength(2);
    expect(cells(0)).toEqual(['1', '7', '0.0 km/h', '100.0 m']);
    expect(cells(1)).toEqual(['2', '-', '0.0 km/h', '50.0 m']);

    const firstRow = body.children[0];
    panel.renderPool({
      ...view,
      rows: [{ name: '3', speed: 0, fitness: 2800 }],
    });
    expect(body.children).toHaveLength(1);
    expect(body.children[0]).toBe(firstRow);
    expect(cells(0)).toEqual(['1', '3', '0.0 km/h', '200.0 m']);
  });

  it('the status dots describe the stored pool it is handed', () => {
    const panel = mount();
    const dot = (id: string): string => byId(panel, id).className;

    panel.renderPool({
      rows: [],
      storedPool: null,
      poolSize: 2,
      carConfig: CAR,
    });
    expect(dot('dot-storage')).toBe('status-dot red');
    expect(dot('dot-pool')).toBe('status-dot red');
    expect(dot('dot-car-config')).toBe('status-dot red');

    panel.renderPool({
      rows: [],
      storedPool: [CAR, CAR],
      poolSize: 2,
      carConfig: CAR,
    });
    expect(dot('dot-storage')).toBe('status-dot green');
    expect(byId(panel, 'dot-storage').title).toBe('2 car(s) in localStorage');
    expect(dot('dot-pool')).toBe('status-dot green');
    expect(dot('dot-car-config')).toBe('status-dot green');

    panel.renderPool({
      rows: [],
      storedPool: [CAR, CAR],
      poolSize: 5,
      carConfig: { ...CAR, width: CAR.width + 1 },
    });
    expect(dot('dot-pool')).toBe('status-dot orange');
    expect(dot('dot-car-config')).toBe('status-dot orange');
    expect(byId(panel, 'dot-car-config').title).toContain(
      `w:${CAR.width}→${CAR.width + 1}`,
    );
  });

  it('tracks the pool rows the user picked, until cleared', () => {
    const panel = mount();
    panel.renderPool({
      rows: [
        { name: '1', speed: 0, fitness: 3 },
        { name: '2', speed: 0, fitness: 2 },
        { name: '3', speed: 0, fitness: 1 },
      ],
      storedPool: null,
      poolSize: 3,
      carConfig: CAR,
    });
    const body = byId(panel, 'poolTableBody');
    (body.children[2] as HTMLElement).click();
    (body.children[0] as HTMLElement).click();
    expect([...panel.selectedPoolIndices].sort()).toEqual([0, 2]);
    expect(body.children[2].classList.contains('selected')).toBe(true);

    (body.children[2] as HTMLElement).click();
    expect([...panel.selectedPoolIndices]).toEqual([0]);

    panel.clearPoolSelection();
    expect(panel.selectedPoolIndices.size).toBe(0);
  });
});

describe('<training-panel> says in words what the dots mean', () => {
  const pool = (count: number): CarInfo[] =>
    Array.from({ length: count }, () => CAR);
  const render = (
    panel: TrainingPanelElement,
    storedPool: CarInfo[] | null,
    carConfig = CAR,
  ): void => panel.renderPool({ rows: [], storedPool, poolSize: 5, carConfig });
  const words = (panel: TrainingPanelElement): (string | null)[] =>
    ['text-pool', 'text-car-config', 'text-storage'].map(
      (id) => byId(panel, id).textContent,
    );

  it('for the pool, the car and the storage', () => {
    const panel = mount();
    render(panel, null);
    expect(words(panel)).toEqual([
      'Not saved',
      'Nothing saved',
      'No saved cars',
    ]);
    render(panel, pool(5));
    expect(words(panel)).toEqual([
      'Saved 5 of 5',
      'Same as saved',
      '5 cars saved in this browser',
    ]);
    render(panel, pool(1), { ...CAR, width: CAR.width + 1 });
    expect(words(panel)).toEqual([
      'Saved 1, size is 5',
      'Differs from saved',
      '1 car saved in this browser',
    ]);
  });

  it('repeats the pool and car colours on their tabs', () => {
    const panel = mount();
    const onTab = (tab: string): string | undefined =>
      panel.querySelector(`[data-tab="${tab}"] .status-dot`)?.className;
    render(panel, pool(4));
    expect(onTab('train')).toBe('status-dot orange');
    expect(onTab('car')).toBe('status-dot green');
    expect(onTab('brain')).toBeUndefined();
  });

  it('becomes the pool card and back with its tab, rows and size', () => {
    const panel = mount();
    render(panel, pool(3));
    panel.querySelector<HTMLButtonElement>('[data-tab="car"]')?.click();
    panel.setPoolFloating(true);
    expect(panel.classList.contains('pool-card')).toBe(true);
    expect(panel.style.width).toBe('300px');
    panel.querySelector<HTMLButtonElement>('#poolCardSizeBtn')?.click();
    expect(panel.style.width).toBe('420px');

    panel.setPoolFloating(false);
    expect(panel.classList.contains('pool-card')).toBe(false);
    expect(panel.style.width).toBe('');
    expect(panel.selectedTab).toBe('car');
    panel.setPoolFloating(true);
    expect(panel.style.width).toBe('420px');
  });
});

describe('<training-panel> tabs', () => {
  it('opens on Train and reports the tab the user opens', () => {
    const panel = mount();
    const opened = vi.fn();
    panel.setTabChangeListener(opened);
    expect(panel.selectedTab).toBe('train');
    panel.querySelector<HTMLButtonElement>('[data-tab="brain"]')?.click();
    expect(opened).toHaveBeenCalledWith('brain');
    expect(panel.selectedTab).toBe('brain');
  });

  it('puts the canvas of the page into the Brain tab', () => {
    const panel = new TrainingPanelElement();
    const canvas = document.createElement('canvas');
    canvas.dataset.slot = 'brain';
    panel.append(canvas);
    document.body.append(panel);
    expect(canvas.closest('[data-tab-panel]')?.id).toBe('panelTabPanel-brain');
    // Moving the panel keeps it there.
    document.body.prepend(panel);
    expect(panel.querySelectorAll('canvas')).toHaveLength(1);
  });
});
