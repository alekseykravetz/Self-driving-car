// @vitest-environment jsdom
/**
 * The custom-element convention (AGENTS.md), checked for every element:
 *  - the constructor writes no attribute and no child, so
 *    `document.createElement(tag)` works in a real browser;
 *  - the element renders once — connecting it again keeps its DOM;
 *  - what it registers outside its own subtree is removed on disconnect.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppIconElement } from '../../../ts/ui/atoms/appIcon.js';
import { AnimationLoopToolbarElement } from '../../../ts/ui/molecules/animationLoopToolbar.js';
import { EditorToolbarElement } from '../../../ts/ui/molecules/editorToolbar.js';
import { GenerationProgressElement } from '../../../ts/ui/molecules/generationProgress.js';
import { LayoutToolbarElement } from '../../../ts/ui/molecules/layoutToolbar.js';
import { PhoneNavElement } from '../../../ts/ui/molecules/phoneNav.js';
import { PreviewSimulatorElement } from '../../../ts/ui/molecules/previewSimulator.js';
import { ShortcutsToolbarElement } from '../../../ts/ui/molecules/shortcutsToolbar.js';
import { WorldLayersToolbarElement } from '../../../ts/ui/molecules/worldLayersToolbar.js';
import { HumanTrainingConfigModalElement } from '../../../ts/ui/organisms/humanTrainingConfigModal.js';
import { HumanTrainingPanelElement } from '../../../ts/ui/organisms/humanTrainingPanel.js';
import { RushHourPanelElement } from '../../../ts/ui/organisms/rushHourPanel.js';
import { StorePanelElement } from '../../../ts/ui/organisms/storePanel.js';
import { TrafficPanelElement } from '../../../ts/ui/organisms/trafficPanel.js';
import { TrainingInitModalElement } from '../../../ts/ui/organisms/trainingInitModal.js';
import { TrainingPanelElement } from '../../../ts/ui/organisms/trainingPanel.js';
import { WorldEditorPanelElement } from '../../../ts/ui/organisms/worldEditorPanel.js';
import { WorldSetupElement } from '../../../ts/ui/organisms/worldSetup.js';

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, value),
  removeItem: (key: string) => void stored.delete(key),
  clear: () => stored.clear(),
});
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  },
);
// <store-panel> starts the store, which fetches the bundled manifests.
vi.stubGlobal(
  'fetch',
  vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })),
);

/** tag → class, and the id the element gives itself (CSS is keyed on it). */
const ELEMENTS: [string, new () => HTMLElement, string | null][] = [
  ['app-icon', AppIconElement, null],
  [
    'animation-loop-toolbar',
    AnimationLoopToolbarElement,
    'animationLoopToolbar',
  ],
  ['editor-toolbar', EditorToolbarElement, 'editorToolbar'],
  ['generation-progress', GenerationProgressElement, null],
  ['layout-toolbar', LayoutToolbarElement, 'layoutToolbar'],
  ['phone-nav', PhoneNavElement, null],
  ['preview-simulator', PreviewSimulatorElement, null],
  ['shortcuts-toolbar', ShortcutsToolbarElement, 'shortcutsToolbar'],
  ['world-layers-toolbar', WorldLayersToolbarElement, 'worldLayersToolbar'],
  ['world-setup', WorldSetupElement, 'topControls'],
  [
    'human-training-config-modal',
    HumanTrainingConfigModalElement,
    'humanTrainingConfigModal',
  ],
  ['human-training-panel', HumanTrainingPanelElement, null],
  ['rush-hour-panel', RushHourPanelElement, 'rushHourPanel'],
  ['store-panel', StorePanelElement, null],
  ['traffic-panel', TrafficPanelElement, 'trafficStatsPanel'],
  ['training-init-modal', TrainingInitModalElement, 'trainingInitModal'],
  ['training-panel', TrainingPanelElement, 'trainingManagerPanel'],
  ['world-editor-panel', WorldEditorPanelElement, 'worldEditorPanel'],
];

/** Listeners currently registered on `document` and `window`, net of removals. */
function trackPageListeners(): { count: () => number; restore: () => void } {
  const live = new Set<string>();
  const ids = new WeakMap<object, number>();
  let next = 0;
  const key = (target: string, type: string, fn: unknown): string => {
    const obj = fn as object;
    if (!ids.has(obj)) ids.set(obj, next++);
    return `${target}:${type}:${ids.get(obj)}`;
  };
  const spies = [
    ['document', document] as const,
    ['window', window] as const,
  ].flatMap(([name, target]) => [
    vi
      .spyOn(target, 'addEventListener')
      .mockImplementation((type: string, fn: unknown) => {
        live.add(key(name, type, fn));
      }),
    vi
      .spyOn(target, 'removeEventListener')
      .mockImplementation((type: string, fn: unknown) => {
        live.delete(key(name, type, fn));
      }),
  ]);
  return {
    count: () => live.size,
    restore: () => spies.forEach((spy) => spy.mockRestore()),
  };
}

beforeEach(() => {
  document.body.innerHTML = '';
  stored.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('custom-element convention', () => {
  it('covers every element the app defines', () => {
    for (const [tag, Class] of ELEMENTS) {
      expect(customElements.get(tag), tag).toBe(Class);
    }
  });

  describe.each(ELEMENTS)('<%s>', (tag, Class, id) => {
    it('is created by document.createElement with no attributes or children', () => {
      const el = document.createElement(tag);
      // A constructor that writes an attribute makes createElement throw in
      // a browser; jsdom reports it by handing back a plain HTMLElement.
      expect(el).toBeInstanceOf(Class);
      expect(el.attributes).toHaveLength(0);
      expect(el.childNodes).toHaveLength(0);
    });

    it('renders on connect and takes its id then', () => {
      const el = document.createElement(tag);
      if (tag === 'app-icon') el.setAttribute('name', 'play');
      document.body.appendChild(el);
      expect(el.children.length).toBeGreaterThan(0);
      expect(el.id).toBe(id ?? '');
    });

    it('keeps its DOM when connected a second time', () => {
      const el = document.createElement(tag);
      if (tag === 'app-icon') el.setAttribute('name', 'play');
      document.body.appendChild(el);
      const first = [...el.children];
      const total = el.querySelectorAll('*').length;

      el.remove();
      document.body.appendChild(el);

      expect(el.children).toHaveLength(first.length);
      expect(el.querySelectorAll('*')).toHaveLength(total);
      if (tag !== 'app-icon') {
        // The same nodes, not a re-render: state and listeners survive.
        expect([...el.children]).toEqual(first);
        [...el.children].forEach((child, i) => expect(child).toBe(first[i]));
      }
    });

    it('leaves nothing registered on the page after disconnect', () => {
      const page = trackPageListeners();
      try {
        const before = page.count();
        const el = document.createElement(tag);
        document.body.appendChild(el);
        const connected = page.count();

        el.remove();
        expect(page.count(), 'after disconnect').toBe(before);

        document.body.appendChild(el);
        expect(page.count(), 'after reconnect').toBe(connected);
        el.remove();
        expect(page.count(), 'after second disconnect').toBe(before);
      } finally {
        page.restore();
      }
    });
  });

  it('<world-setup> removes its page click listener once configured', () => {
    const page = trackPageListeners();
    try {
      const el = document.createElement('world-setup') as WorldSetupElement;
      document.body.appendChild(el);
      el.configureSelectors({ carMode: 'multi' });
      el.configureSelectors({ carMode: 'single' });
      // One listener for both pickers, however often it is configured.
      expect(page.count()).toBe(1);
      el.remove();
      expect(page.count()).toBe(0);
      document.body.appendChild(el);
      expect(page.count()).toBe(1);
    } finally {
      page.restore();
    }
  });

  it('<world-setup> picker button toggles once per click after reconfiguring', () => {
    const el = document.createElement('world-setup') as WorldSetupElement;
    document.body.appendChild(el);
    el.configureSelectors({ carMode: 'multi' });
    el.configureSelectors({ carMode: 'multi' });
    const button = el.querySelector<HTMLElement>('#loadWorldBtn');
    const popover = el.querySelector<HTMLElement>('#worldPicker');
    expect(popover?.hidden).toBe(true);
    button?.click();
    expect(popover?.hidden).toBe(false);
    // A click elsewhere on the page closes it.
    document.body.click();
    expect(popover?.hidden).toBe(true);
  });

  it('<store-panel> listens to storage and visibility only while connected', () => {
    const page = trackPageListeners();
    try {
      const el = document.createElement('store-panel');
      document.body.appendChild(el);
      expect(page.count()).toBe(2);
      el.remove();
      expect(page.count()).toBe(0);
    } finally {
      page.restore();
    }
  });
});
