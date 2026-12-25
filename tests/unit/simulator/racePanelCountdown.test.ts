// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RacePanel } from '../../../ts/simulator/racing/racePanel.js';

vi.mock('../../../ts/audio/sound.js', () => ({ beep: vi.fn() }));

describe('RacePanel countdown', () => {
  let panel: RacePanel;

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = `
      <world-setup></world-setup><div id="counter"></div>
      <div id="statistics"></div>`;
    panel = new RacePanel();
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  /** What the counter shows now and after each of the next four seconds. */
  const countdown = (): string[] => {
    const shown = [panel.counter.innerText];
    for (let i = 0; i < 4; i++) {
      vi.advanceTimersByTime(1000);
      shown.push(panel.counter.innerText);
    }
    return shown;
  };

  it('shows each number for a second, then lets the cars drive', () => {
    const started = vi.fn();
    panel.startCounter(started);
    vi.advanceTimersByTime(3999);
    expect(panel.counter.innerText).toBe('GO!');
    expect(started).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(panel.counter.innerText).toBe('');
    expect(started).toHaveBeenCalledTimes(1);
  });

  it('a restart in the middle of a countdown replaces it', () => {
    const first = vi.fn();
    const second = vi.fn();
    panel.startCounter(first);
    vi.advanceTimersByTime(1600);

    panel.startCounter(second);
    vi.advanceTimersByTime(999);
    expect(panel.counter.innerText, 'the whole first second').toBe('3');
    vi.advanceTimersByTime(3000);
    expect(second, 'no early start').not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();

    panel.startCounter(second);
    expect(countdown()).toEqual(['3', '2', '1', 'GO!', '']);
  });
});
