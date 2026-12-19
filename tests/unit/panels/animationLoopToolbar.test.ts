// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AnimationLoopToolbarElement } from '../../../ts/ui/molecules/animationLoopToolbar.js';

/**
 * The toolbar is a view of the loop state the simulator shell owns: it shows
 * what it is told and reports clicks; it never changes state on its own.
 */
describe('AnimationLoopToolbarElement', () => {
  let el: AnimationLoopToolbarElement;

  const pauseBtn = (): HTMLButtonElement =>
    el.querySelector<HTMLButtonElement>('#loopPauseBtn')!;
  const pauseIcon = (): string | null =>
    pauseBtn().querySelector('app-icon')!.getAttribute('name');
  const intervalInput = (): HTMLInputElement =>
    el.querySelector<HTMLInputElement>('#renderInterval')!;
  const timeText = (): string =>
    el.querySelector('#elapsedTimeDisplay')!.textContent!.trim();

  beforeEach(() => {
    el = new AnimationLoopToolbarElement();
    document.body.appendChild(el);
  });

  afterEach(() => {
    document.body.removeChild(el);
  });

  describe('pause button', () => {
    it('reports a click and leaves its own look alone', () => {
      const listener = vi.fn();
      el.setPauseToggleListener(listener);

      pauseBtn().click();

      expect(listener).toHaveBeenCalledTimes(1);
      // The owner has not answered yet, so the button still shows "running".
      expect(pauseIcon()).toBe('pause');
      expect(pauseBtn().classList.contains('active')).toBe(true);
    });

    it('does nothing when no listener is set', () => {
      expect(() => pauseBtn().click()).not.toThrow();
      expect(pauseIcon()).toBe('pause');
    });

    it('setPaused() shows the state it is given', () => {
      el.setPaused(true);
      expect(pauseIcon()).toBe('play');
      expect(pauseBtn().classList.contains('active')).toBe(false);

      el.setPaused(false);
      expect(pauseIcon()).toBe('pause');
      expect(pauseBtn().classList.contains('active')).toBe(true);
    });
  });

  describe('render interval', () => {
    it('reports the + / − buttons, clamped to [1, 60]', () => {
      const listener = vi.fn();
      el.setRenderIntervalListener(listener);
      const inc = el.querySelector<HTMLButtonElement>('#renderIntervalInc')!;
      const dec = el.querySelector<HTMLButtonElement>('#renderIntervalDec')!;

      inc.click();
      expect(listener).toHaveBeenLastCalledWith(2);
      expect(intervalInput().value).toBe('2');

      dec.click();
      dec.click();
      expect(listener).toHaveBeenLastCalledWith(1);
      expect(intervalInput().value).toBe('1');

      el.setRenderInterval(60);
      inc.click();
      expect(listener).toHaveBeenLastCalledWith(60);
      expect(intervalInput().value).toBe('60');
    });

    it('reports a typed value, clamped and rounded', () => {
      const listener = vi.fn();
      el.setRenderIntervalListener(listener);
      const input = intervalInput();

      input.value = '7';
      input.dispatchEvent(new Event('change'));
      expect(listener).toHaveBeenLastCalledWith(7);

      input.value = '500';
      input.dispatchEvent(new Event('change'));
      expect(listener).toHaveBeenLastCalledWith(60);

      input.value = '';
      input.dispatchEvent(new Event('change'));
      expect(listener).toHaveBeenLastCalledWith(1);
    });

    it('setRenderInterval() shows the value without reporting it back', () => {
      const listener = vi.fn();
      el.setRenderIntervalListener(listener);

      el.setRenderInterval(12);

      expect(intervalInput().value).toBe('12');
      expect(listener).not.toHaveBeenCalled();
    });
  });

  describe('elapsed time', () => {
    it('setElapsedFrames() shows simulated time as HH:MM:SS', () => {
      expect(timeText()).toBe('00:00:00');

      el.setElapsedFrames(60 * 75);
      expect(timeText()).toBe('00:01:15');
    });

    it('reports the reset button and leaves the readout to the owner', () => {
      const listener = vi.fn();
      el.setResetTimeListener(listener);
      el.setElapsedFrames(600);

      el.querySelector<HTMLButtonElement>('#resetTimeBtn')!.click();

      expect(listener).toHaveBeenCalledTimes(1);
      expect(timeText()).toBe('00:00:10');
    });
  });

  it('shows the last state it was given again after a re-connect', () => {
    el.setPaused(true);
    el.setRenderInterval(4);
    el.setElapsedFrames(120);

    el.connectedCallback();

    expect(pauseIcon()).toBe('play');
    expect(pauseBtn().classList.contains('active')).toBe(false);
    expect(intervalInput().value).toBe('4');
    expect(timeText()).toBe('00:00:02');
  });

  it('recordFrame() never throws, drawn frame or not', () => {
    expect(() => {
      el.recordFrame(true);
      el.recordFrame(false);
      el.recordFrame();
    }).not.toThrow();
  });
});
