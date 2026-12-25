// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SPEED_BANDS } from '../../../ts/simulation/flow/speedBands.js';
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
    expect(find<HTMLInputElement>('rushWindowStart').value).toBe('08:00');
    expect(find<HTMLInputElement>('rushWindowEnd').value).toBe('09:00');
    expect(panel.settings).toEqual({
      areaPerCar: 380,
      windowStart: 28800,
      windowEnd: 32400,
    });
  });

  it('reports a changed setting', () => {
    const listener = vi.fn();
    panel.setSettingsListener(listener);
    type('rushAreaPerCar', '200');
    type('rushWindowEnd', '08:30');
    expect(listener).toHaveBeenLastCalledWith({
      areaPerCar: 200,
      windowStart: 28800,
      windowEnd: 30600,
    });
    expect(panel.settings.areaPerCar).toBe(200);
  });

  it('corrects what cannot be simulated, and shows the correction', () => {
    type('rushAreaPerCar', '1');
    expect(panel.settings.areaPerCar).toBe(50);
    type('rushWindowEnd', '07:00');
    expect(find<HTMLInputElement>('rushWindowEnd').value).toBe('08:05');
    type('rushWindowStart', '');
    expect(find<HTMLInputElement>('rushWindowStart').value).toBe('08:00');
    type('rushWindowStart', '23:59');
    expect(find<HTMLInputElement>('rushWindowEnd').value).toBe('23:59');
    expect(panel.settings.windowEnd).toBeGreaterThan(
      panel.settings.windowStart,
    );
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
