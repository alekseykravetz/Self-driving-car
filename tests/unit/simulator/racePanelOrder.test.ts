// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Car } from '../../../ts/car/car.js';
import { RacePanel } from '../../../ts/simulator/racing/racePanel.js';

const car = (values: Partial<Car>): Car =>
  ({ type: 'AI', name: 'AI', damaged: false, ...values }) as Car;

describe('RacePanel order list', () => {
  let panel: RacePanel;
  const row = (index: number): HTMLElement =>
    document.getElementById(`stat_${index}`)!;

  beforeEach(() => {
    document.body.innerHTML = `
      <world-setup></world-setup><div id="counter"></div>
      <div id="statistics"><div id="stat_0"></div><div id="stat_1"></div></div>`;
    panel = new RacePanel();
    panel.showOrderList();
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('shows rank, name, time and damage, and marks the player', () => {
    panel.updateStatistics([
      car({ name: 'AI 1', finishTime: 750 }),
      car({ name: 'Player', type: 'KEYS', damaged: true }),
    ]);
    expect(row(0).querySelector('.stat-rank')!.textContent).toBe('1');
    expect(row(0).querySelector('.stat-name')!.textContent).toBe('AI 1');
    expect(row(0).querySelector('.stat-time')!.textContent).toBe('12.5 s');
    expect(row(0).querySelector('[name="trophy"]')).not.toBeNull();
    expect(row(1).querySelector('[name="skull"]')).not.toBeNull();
    expect(row(1).querySelector('.stat-time')).toBeNull();
    expect(row(1).classList.contains('stat--player')).toBe(true);
    expect(row(0).classList.contains('stat--player')).toBe(false);
  });

  it('rewrites a row only when it changed, also for equal names', () => {
    const player = car({ name: 'Same', type: 'KEYS' });
    const other = car({ name: 'Same' });
    panel.updateStatistics([player, other]);
    const before = row(0).firstChild;
    panel.updateStatistics([player, other]);
    expect(row(0).firstChild).toBe(before);
    panel.updateStatistics([other, player]);
    expect(row(0).classList.contains('stat--player')).toBe(false);
    expect(row(1).classList.contains('stat--player')).toBe(true);
  });
});
