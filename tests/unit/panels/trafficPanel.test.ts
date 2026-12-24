// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TrafficPanelElement } from '../../../ts/ui/organisms/trafficPanel.js';

function mount(): TrafficPanelElement {
  const panel = new TrafficPanelElement();
  const canvas = document.createElement('canvas');
  canvas.dataset.slot = 'brain';
  panel.append(canvas);
  document.body.append(panel);
  return panel;
}

function byId(panel: HTMLElement, id: string): HTMLElement {
  const el = panel.querySelector<HTMLElement>(`#${id}`);
  if (!el) throw new Error(`missing #${id}`);
  return el;
}

function setCount(panel: HTMLElement, value: string): void {
  const input = byId(panel, 'trafficSpawnCount') as HTMLInputElement;
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

beforeEach(() => {
  document.body.replaceChildren();
});

describe('<traffic-panel>', () => {
  it('opens on Spawn, reports tab changes and keeps the canvas of the page', () => {
    const panel = mount();
    const onTab = vi.fn();
    panel.setTabChangeListener(onTab);
    expect(panel.selectedTab).toBe('spawn');
    expect(panel.querySelector('[data-tab-panel="brain"] canvas')).not.toBe(
      null,
    );
    panel.querySelector<HTMLElement>('[data-tab="brain"]')?.click();
    expect(onTab).toHaveBeenCalledWith('brain');
    expect(panel.selectedTab).toBe('brain');
  });

  it('a switch asks for the other state and shows only what it is told', () => {
    const panel = mount();
    const onReverse = vi.fn();
    const onGreen = vi.fn();
    panel.setReverseListener(onReverse);
    panel.setGreenLightsListener(onGreen);
    const reverse = byId(panel, 'trafficReverseSwitch');

    reverse.click();
    expect(onReverse).toHaveBeenLastCalledWith(true);
    expect(reverse.getAttribute('aria-checked')).toBe('false');
    panel.setReverse(true);
    expect(reverse.getAttribute('aria-checked')).toBe('true');
    reverse.click();
    expect(onReverse).toHaveBeenLastCalledWith(false);

    byId(panel, 'trafficGreenSwitch').click();
    expect(onGreen).toHaveBeenLastCalledWith(true);
  });

  it('the main button names and spawns the chosen count', () => {
    const panel = mount();
    const onSpawn = vi.fn();
    panel.setSpawnListener(onSpawn);
    const button = byId(panel, 'trafficSpawnCustomBtn');
    expect(button.textContent).toContain('Spawn 1,000 cars');
    setCount(panel, '1');
    expect(button.textContent?.trim()).toBe('Spawn 1 car');
    button.click();
    panel.spawnChosenCount();
    expect(onSpawn.mock.calls).toEqual([[1], [1]]);

    setCount(panel, '');
    expect(button.textContent?.trim()).toBe('Spawn cars');
    button.click();
    expect(onSpawn).toHaveBeenCalledTimes(2);

    byId(panel, 'trafficSpawn2kBtn').click();
    expect(onSpawn).toHaveBeenLastCalledWith(2000);
  });
});
