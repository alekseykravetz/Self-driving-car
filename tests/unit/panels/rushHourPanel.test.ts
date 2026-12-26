// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SPEED_BANDS } from '../../../ts/simulation/flow/speedBands.js';
import type { JamPlace } from '../../../ts/simulation/flow/worstPlaces.js';
import { LayoutToolbarElement } from '../../../ts/ui/molecules/layoutToolbar.js';
import { RushHourPanelElement } from '../../../ts/ui/organisms/rushHourPanel.js';

describe('<rush-hour-panel>', () => {
  let panel: RushHourPanelElement;
  const find = <T extends HTMLElement = HTMLElement>(id: string): T =>
    panel.querySelector<T>(`#${id}`)!;
  const type = (id: string, value: string): void => {
    const input = find<HTMLInputElement>(id);
    input.value = value;
    input.dispatchEvent(new Event('change'));
  };

  beforeEach(() => {
    panel = new RushHourPanelElement();
    document.body.replaceChildren(panel);
  });

  it('shows the default morning', () => {
    expect(find<HTMLInputElement>('rushAreaPerCar').value).toBe('380');
    expect(find<HTMLInputElement>('rushWindowStart').value).toBe('07:00');
    expect(find<HTMLInputElement>('rushWindowEnd').value).toBe('08:00');
    expect(panel.settings).toEqual({
      areaPerCar: 380,
      windowStart: 25200,
      windowEnd: 28800,
      windowPeak: 26400,
      peakShape: 'normal',
      exitShares: null,
    });
  });

  it('reports a changed setting', () => {
    const listener = vi.fn();
    panel.setSettingsListener(listener);
    type('rushAreaPerCar', '200');
    type('rushWindowEnd', '07:30');
    expect(listener).toHaveBeenLastCalledWith({
      areaPerCar: 200,
      windowStart: 25200,
      windowEnd: 27000,
      // Still a third of the way through.
      windowPeak: 25800,
      peakShape: 'normal',
      exitShares: null,
    });
    expect(panel.settings.areaPerCar).toBe(200);
  });

  it('corrects what cannot be simulated, and shows the correction', () => {
    type('rushAreaPerCar', '1');
    expect(panel.settings.areaPerCar).toBe(50);
    type('rushWindowEnd', '06:00');
    expect(find<HTMLInputElement>('rushWindowEnd').value).toBe('07:05');
    type('rushWindowStart', '');
    expect(find<HTMLInputElement>('rushWindowStart').value).toBe('07:00');
    type('rushWindowStart', '23:59');
    expect(find<HTMLInputElement>('rushWindowEnd').value).toBe('23:59');
    expect(panel.settings.windowEnd).toBeGreaterThan(
      panel.settings.windowStart,
    );
  });

  it('takes the busiest moment, inside the window', () => {
    type('rushWindowPeak', '07:45');
    expect(panel.settings.windowPeak).toBe(7.75 * 3600);
    type('rushWindowPeak', '11:00');
    expect(find<HTMLInputElement>('rushWindowPeak').value).toBe('08:00');
    const press = (shape: string): void =>
      panel.querySelector<HTMLElement>(`[data-peak="${shape}"]`)!.click();
    press('even');
    expect(panel.settings.peakShape).toBe('even');
    expect(find<HTMLInputElement>('rushWindowPeak').disabled).toBe(true);
    press('sharp');
    expect(find<HTMLInputElement>('rushWindowPeak').disabled).toBe(false);
  });

  it('shares the cars out between the exits, from what they have now', () => {
    const listener = vi.fn();
    panel.setSettingsListener(listener);
    panel.setExits([
      { name: 'Harbour', cars: 750 },
      { name: undefined, cars: 250 },
    ]);
    const inputs = [
      ...panel.querySelectorAll<HTMLInputElement>('.rush-exit input'),
    ];
    const list = find('rushExits').textContent;
    expect(list).toContain('Harbour');
    expect(list).toContain('750 cars');
    expect(inputs.map(({ hidden }) => hidden)).toEqual([true, true]);
    panel.querySelector<HTMLElement>('[data-exits="shares"]')!.click();
    expect(panel.settings.exitShares).toEqual([75, 25]);
    inputs[1].value = '140';
    inputs[1].dispatchEvent(new Event('change', { bubbles: true }));
    expect(listener).toHaveBeenLastCalledWith(
      expect.objectContaining({ exitShares: [75, 100] }),
    );
    panel.setPlan(1000, 2, 0, null);
    expect(find('rushPlan').textContent).toContain('shared out between 2');
    panel.forgetExitShares();
    expect(panel.settings.exitShares).toBeNull();
    expect(inputs.map(({ hidden }) => hidden)).toEqual([true, true]);
  });

  it('lists the closed roads, and reports the one to open', () => {
    const open = vi.fn();
    const pick = vi.fn();
    panel.setOpenRoadListener(open);
    panel.setPickRoadListener(pick);
    find('rushPickRoad').click();
    expect(pick).toHaveBeenCalledOnce();
    panel.setPickingRoad(true);
    expect(find('rushPickRoad').getAttribute('aria-pressed')).toBe('true');
    panel.setClosedRoads(['<b>Main</b>', undefined]);
    expect(panel.querySelector('#rushClosed b')).toBeNull();
    const buttons = panel.querySelectorAll<HTMLElement>('#rushClosed button');
    expect(buttons).toHaveLength(2);
    buttons[1].click();
    expect(open).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('sets a kept run beside this one', () => {
    const change = panel.querySelector<HTMLButtonElement>(
      '[data-overlay="change"]',
    )!;
    expect(change.disabled).toBe(true);
    const settings = { ...panel.settings, closedRoads: [] };
    const current = { ...settings, closedRoads: [4] };
    panel.setKeptRun({ settings, current, comparison: null });
    expect(find('rushCompare').hidden).toBe(true);
    expect(find('rushCompareHint').textContent).toContain('is kept');
    const kept = {
      cars: 9000,
      lostSeconds: 100 * 3600,
      lostPerCar: 40,
      mostDriving: 3000,
      arrived: 9000,
      lastArrivalAt: 10 * 3600,
    };
    panel.setKeptRun({
      settings,
      current,
      comparison: {
        until: null,
        kept,
        current: {
          ...kept,
          lostSeconds: 88 * 3600,
          arrived: 8000,
          lastArrivalAt: null,
        },
        change: new Float32Array(),
      },
    });
    const cells = [...find('rushCompare').querySelectorAll('tbody tr')].map(
      (row) => [...row.children].map((cell) => cell.textContent!.trim()),
    );
    expect(cells).toContainEqual(['Time lost', '100 h', '88 h (−12%)']);
    expect(cells).toContainEqual(['Last car left', '10:00', '—']);
    expect(find('rushThisSettings').textContent).toContain('1 closed road');
    expect(change.disabled).toBe(false);
    panel.setKeptRun(null);
    expect(find('rushCompare').hidden).toBe(true);
    expect(find('rushForgetBtn').hidden).toBe(true);
  });

  it('names the main action after the state, and locks the settings', () => {
    const start = find<HTMLButtonElement>('rushStartBtn');
    const reset = find<HTMLButtonElement>('rushResetBtn');
    const settings = find<HTMLFieldSetElement>('rushSettings');
    const seen = (
      ['ready', 'running', 'paused', 'finished', 'impossible'] as const
    ).map((state) => {
      panel.setState(state);
      return [
        find('rushStartLabel').textContent,
        start.disabled,
        reset.disabled,
        settings.disabled,
      ];
    });
    expect(seen).toEqual([
      ['Start', false, true, false],
      ['Pause', false, false, true],
      ['Continue', false, false, true],
      ['Run again', false, false, true],
      ['Start', true, true, false],
    ]);
  });

  it('reports the buttons and leaves the state to the page', () => {
    const main = vi.fn();
    const reset = vi.fn();
    const speed = vi.fn();
    panel.setMainActionListener(main);
    panel.setResetListener(reset);
    panel.setSpeedListener(speed);
    find('rushStartBtn').click();
    panel.setState('running');
    find('rushResetBtn').click();
    const fast = panel.querySelector<HTMLElement>('[data-speed="60"]')!;
    fast.click();
    expect(main).toHaveBeenCalledOnce();
    expect(reset).toHaveBeenCalledOnce();
    expect(speed).toHaveBeenCalledExactlyOnceWith(60);
    expect(fast.getAttribute('aria-pressed')).toBe('false');
    panel.setSpeed(60);
    expect(fast.getAttribute('aria-pressed')).toBe('true');
  });

  it('shows the clock and the counters', () => {
    panel.setCounts({
      time: 8 * 3600 + 5 * 60 + 9.8,
      total: 5000,
      driving: 1234,
      waiting: 5,
      arrived: 67,
      freed: 0,
    });
    expect(
      ['rushClock', 'rushDriving', 'rushWaiting', 'rushArrived'].map(
        (id) => find(id).textContent,
      ),
    ).toEqual(['08:05:09', '1,234', '5', '67']);
  });

  it('owns up to cars it had to let go, and only then', () => {
    const counts = { time: 0, total: 9, driving: 9, waiting: 0, arrived: 0 };
    panel.setCounts({ ...counts, freed: 0 });
    expect(find('rushFreed').hidden).toBe(true);
    panel.setCounts({ ...counts, freed: 3 });
    expect(find('rushFreed').hidden).toBe(false);
    expect(find('rushFreed').textContent).toContain('let go: 3.');
  });

  it('says what will happen, or why nothing can', () => {
    panel.setPlan(9226, 9, 121, null);
    expect(find('rushPlan').textContent).toContain('9,226 cars');
    expect(find('rushPlan').textContent).toContain('121 buildings');
    panel.setPlan(0, 0, 0, 'no-exits');
    expect(find('rushPlan').textContent).toContain('No way out');
  });

  const JAM: JamPlace = {
    link: 7,
    point: { x: 0, y: 0 },
    street: 'Main',
    crossStreet: 'Hill',
    cause: 'light',
    lostSeconds: 36000,
    longestQueue: 1083,
    longestQueueAt: 8.5 * 3600,
  };
  const rows = (): (string | null)[][] =>
    [...panel.querySelectorAll('.rush-place')].map((row) =>
      ['rank', 'name', 'lost', 'cause'].map(
        (part) => row.querySelector(`.rush-place-${part}`)!.textContent,
      ),
    );

  it('lists the worst places: where, how much time, and why', () => {
    expect(find('rushPlacesHint').textContent).toContain('Nobody');
    panel.setPlaces(
      [
        JAM,
        {
          ...JAM,
          street: undefined,
          cause: 'narrow',
          lostSeconds: 5400,
          longestQueue: 0,
        },
        { ...JAM, street: undefined, crossStreet: undefined, lostSeconds: 660 },
      ],
      0,
    );
    expect(rows()).toEqual([
      [
        '1',
        'Main / Hill',
        '10 h',
        'Traffic light · queue up to 1,080 m at 08:30',
      ],
      ['2', 'Hill', '1.5 h', 'The road gets narrower'],
      [
        '3',
        'Road without a name',
        '11 min',
        'Traffic light · queue up to 1,080 m at 08:30',
      ],
    ]);
  });

  it('writes a street name as text, never as markup', () => {
    panel.setPlaces([{ ...JAM, street: '<img src=x>' }], -1);
    expect(panel.querySelector('#rushPlaces img')).toBeNull();
    expect(rows()[0][1]).toBe('<img src=x> / Hill');
  });

  it('keeps the rows while the list is sorted anew, and reports a press', () => {
    const listener = vi.fn();
    panel.setPlaceListener(listener);
    panel.setPlaces([JAM, JAM], 1);
    const second = panel.querySelectorAll<HTMLElement>('.rush-place')[1];
    expect(second.getAttribute('aria-pressed')).toBe('true');
    panel.setPlaces([JAM, { ...JAM, street: 'Dock' }], 0);
    expect(panel.querySelectorAll('.rush-place')[1]).toBe(second);
    expect(second.getAttribute('aria-pressed')).toBe('false');
    second.click();
    expect(listener).toHaveBeenCalledExactlyOnceWith(1);
    panel.setPlaces([JAM], -1);
    expect(rows()).toHaveLength(1);
  });

  it('reports what to colour the map by, and leaves it to the page', () => {
    const listener = vi.fn();
    panel.setOverlayListener(listener);
    const button = panel.querySelector<HTMLElement>('[data-overlay="lost"]')!;
    button.click();
    expect(listener).toHaveBeenCalledExactlyOnceWith('lost');
    expect(button.getAttribute('aria-pressed')).toBe('false');
    panel.setOverlay('lost');
    expect(button.getAttribute('aria-pressed')).toBe('true');
  });

  it('draws the cars on the road over the morning', () => {
    panel.setHistory([
      { time: 25200, driving: 0 },
      { time: 25260, driving: 42 },
    ]);
    expect(find('rushChart').textContent).toContain('Most: 42 at 07:01');
    expect(find('rushChart').textContent).toContain('08:00');
  });

  it('explains every colour', () => {
    expect(panel.querySelectorAll('#rushLegend li')).toHaveLength(
      SPEED_BANDS.length,
    );
  });
});

describe('<layout-toolbar> on a page without a 3D view', () => {
  it('has no 3D view, and no choice of the large one', () => {
    const toolbar = new LayoutToolbarElement();
    document.body.replaceChildren(toolbar);
    expect(toolbar.showCameraView).toBe(true);
    toolbar.hideCameraView();
    expect(toolbar.showCameraView).toBe(false);
    // Also after something reads the buttons again.
    toolbar.applyMobileDefaults();
    expect(toolbar.showCameraView).toBe(false);
    const isShown = (selector: string): boolean =>
      toolbar.querySelector<HTMLElement>(selector)!.style.display !== 'none';
    expect(isShown('#showCameraView')).toBe(false);
    expect(isShown('[data-large-view]')).toBe(false);
    expect(isShown('#showMiniMap')).toBe(true);
  });
});
