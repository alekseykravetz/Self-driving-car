// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HumanTrainingPanelElement } from '../../../ts/ui/organisms/humanTrainingPanel.js';

function mount(): HumanTrainingPanelElement {
  const panel = new HumanTrainingPanelElement();
  document.body.append(panel);
  return panel;
}

function byId(panel: HTMLElement, id: string): HTMLElement {
  const el = panel.querySelector<HTMLElement>(`#${id}`);
  if (!el) throw new Error(`missing #${id}`);
  return el;
}

beforeEach(() => {
  document.body.replaceChildren();
});

describe('<human-training-panel>', () => {
  it('opens on Learn, reports tab changes and has one set of keys', () => {
    const panel = mount();
    const onTab = vi.fn();
    panel.setTabChangeListener(onTab);
    expect(panel.selectedTab).toBe('learn');
    panel.querySelector<HTMLElement>('[data-tab="car"]')?.click();
    expect(onTab).toHaveBeenCalledWith('car');
    expect(document.querySelectorAll('.ht-key')).toHaveLength(4);
  });

  it('the switches ask, and follow the state they are given', () => {
    const panel = mount();
    const onLearning = vi.fn();
    const onAutopilot = vi.fn();
    panel.setLearningListener(onLearning);
    panel.setAutopilotListener(onAutopilot);
    const learn = byId(panel, 'htLearnSwitch');
    const autopilot = byId(panel, 'htAutopilotSwitch');

    learn.click();
    expect(onLearning).toHaveBeenLastCalledWith(false);
    expect(learn.getAttribute('aria-checked')).toBe('true');
    panel.setLearningState(false);
    expect(learn.getAttribute('aria-checked')).toBe('false');
    expect(byId(panel, 'htLearningState').textContent).toBe('PAUSED');

    autopilot.click();
    expect(onAutopilot).toHaveBeenLastCalledWith(true);
    panel.setAutopilotActive(true);
    expect(autopilot.getAttribute('aria-checked')).toBe('true');
    // In no tab, so that every tab shows it.
    const banner = byId(panel, 'htAutopilotBanner');
    expect(banner.closest('[data-tab-panel]')).toBeNull();
    expect(banner.style.display).not.toBe('none');
  });

  it('says in words, on both dots, whether the brain is saved', () => {
    const panel = mount();
    const dots = [
      byId(panel, 'htStorageDot'),
      panel.querySelector('[data-dot-copy="storage"]')!,
    ];
    panel.setSaveState(true);
    expect(byId(panel, 'htStorageText').textContent).toBe('Saved');
    for (const dot of dots) expect(dot.classList.contains('green')).toBe(true);
    panel.setSaveState(false);
    expect(byId(panel, 'htStorageText').textContent).toBe('Not saved yet');
    for (const dot of dots) {
      expect(dot.classList.contains('green')).toBe(false);
      expect(dot.classList.contains('orange')).toBe(true);
    }
  });

  it('offers to rebuild or undo only while an edit waits', () => {
    const panel = mount();
    const onApply = vi.fn();
    const onUndo = vi.fn();
    panel.setCarConfigApplyListener(onApply);
    panel.setCarConfigUndoListener(onUndo);
    const apply = byId(panel, 'applyCarConfigBtn') as HTMLButtonElement;
    const undo = byId(panel, 'undoCarConfigBtn') as HTMLButtonElement;
    const tab = panel.querySelector('[data-tab="car"]')!;
    expect(apply.textContent).toContain('Rebuild the car');
    expect([apply.disabled, undo.disabled]).toEqual([true, true]);

    panel.setCarConfigPending(true);
    expect([apply.disabled, undo.disabled]).toEqual([false, false]);
    expect(byId(panel, 'text-car-config').textContent).toBe('Not running yet');
    expect(tab.classList.contains('pending')).toBe(true);
    apply.click();
    undo.click();
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onUndo).toHaveBeenCalledTimes(1);

    panel.setCarConfigPending(false);
    expect(apply.disabled).toBe(true);
    expect(tab.classList.contains('pending')).toBe(false);
  });
});
