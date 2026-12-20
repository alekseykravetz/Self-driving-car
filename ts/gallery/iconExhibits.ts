import { requireElement } from '../ui/atoms/dom.js';
import { html, type SafeHtml } from '../ui/atoms/html.js';
import type { IconName } from '../ui/atoms/iconRegistry.js';
import type { Exhibit } from './exhibit.js';
import { ALL_ICON_NAMES, CATEGORY_ORDER, metaFor } from './iconMeta.js';
import { addSample } from './sample.js';

const badges = (name: IconName): SafeHtml => {
  const meta = metaFor(name);
  return html`
    <span class="gallery-badges">
      ${meta.idle
        ? html`<span class="gallery-badge gallery-badge--idle">idle</span>`
        : null}
      ${meta.hover
        ? html`<span class="gallery-badge gallery-badge--hover">hover</span>`
        : null}
      ${!meta.idle && !meta.hover
        ? html`<span class="gallery-badge">static</span>`
        : null}
    </span>
  `;
};

const tile = (name: IconName): SafeHtml => html`
  <div class="gallery-tile card" title="${metaFor(name).desc}">
    <app-icon name="${name}" animate label="${name}"></app-icon>
    <code>${name}</code>
    ${badges(name)}
  </div>
`;

/** Icon names by category, in gallery order; uncategorised icons come last. */
export function iconsByCategory(
  names: readonly IconName[] = ALL_ICON_NAMES,
): { category: string; names: IconName[] }[] {
  const categories = [...CATEGORY_ORDER];
  for (const name of names) {
    const category = metaFor(name).category;
    if (!categories.includes(category)) categories.push(category);
  }
  return categories
    .map((category) => ({
      category,
      names: names.filter((n) => metaFor(n).category === category),
    }))
    .filter((group) => group.names.length > 0);
}

/** A token's value when it is a 6-digit hex colour, which a colour input needs. */
function hexToken(name: string): string {
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return /^#[0-9a-f]{6}$/i.test(value) ? value : '#000000';
}

export const ICON_EXHIBITS: Exhibit[] = [
  {
    id: 'icons',
    group: 'Foundations',
    title: 'Icons',
    tag: 'app-icon',
    note: `All ${ALL_ICON_NAMES.length} icons of <app-icon>, with the idle animation on (the animate attribute). Hover a tile for its hover reaction. A monochrome icon follows the text colour; a multi-colour one reads --icon-a / --icon-b / --icon-c.`,
    mount(stage) {
      addSample(
        stage,
        html`${iconsByCategory().map(
          ({ category, names }) => html`
            <h3 class="gallery-section-title">${category} · ${names.length}</h3>
            <div class="gallery-grid">${names.map(tile)}</div>
          `,
        )}`,
      );
    },
  },
  {
    id: 'icon-playground',
    group: 'Foundations',
    title: 'Icon playground',
    note: 'Pick an icon and change its size, colours and idle animation. Hover the button for the hover reaction.',
    mount(stage) {
      const block = addSample(
        stage,
        html`
          <div class="gallery-playground">
            <button
              class="toolbar-btn gallery-playground-target"
              data-role="target"
            >
              <app-icon name="traffic-light" animate></app-icon>
            </button>
            <div class="gallery-playground-controls">
              <label for="galleryIconName">Icon</label>
              <select id="galleryIconName">
                ${ALL_ICON_NAMES.map(
                  (name) => html`<option value="${name}">${name}</option>`,
                )}
              </select>
              <label for="galleryIconSize">Size</label>
              <input
                id="galleryIconSize"
                type="range"
                min="16"
                max="200"
                step="4"
                value="96"
              />
              <label for="galleryIconAnimate">Idle animation</label>
              <input id="galleryIconAnimate" type="checkbox" checked />
              <label for="galleryIconColor">Text colour</label>
              <input id="galleryIconColor" type="color" />
              <label for="galleryIconAccent">--icon-a</label>
              <input id="galleryIconAccent" type="color" />
            </div>
          </div>
        `,
      );
      const target = requireElement(
        '[data-role="target"]',
        HTMLButtonElement,
        block,
      );
      const icon = requireElement('app-icon', HTMLElement, target);
      const name = requireElement('#galleryIconName', HTMLSelectElement, block);
      const size = requireElement('#galleryIconSize', HTMLInputElement, block);
      const animate = requireElement(
        '#galleryIconAnimate',
        HTMLInputElement,
        block,
      );
      const color = requireElement(
        '#galleryIconColor',
        HTMLInputElement,
        block,
      );
      const accent = requireElement(
        '#galleryIconAccent',
        HTMLInputElement,
        block,
      );
      name.value = 'traffic-light';
      color.value = hexToken('--color-text-primary');
      accent.value = hexToken('--color-accent-red');

      const apply = (): void => {
        icon.setAttribute('name', name.value);
        icon.toggleAttribute('animate', animate.checked);
        target.style.setProperty('font-size', `${size.value}px`);
        target.style.setProperty('color', color.value);
        target.style.setProperty('--icon-a', accent.value);
      };
      block.addEventListener('input', apply);
      apply();
    },
  },
  {
    id: 'icon-animations',
    group: 'Foundations',
    title: 'Icon animation reference',
    note: 'Every icon: whether it animates, its idle loop (needs the animate attribute) and its hover reaction (fires when the icon, or the button or card around it, is hovered). The note column flags parts that look animatable but have no keyframe yet. All motion is off under prefers-reduced-motion.',
    mount(stage) {
      addSample(
        stage,
        html`
          <table class="gallery-table">
            <thead>
              <tr>
                <th></th>
                <th>Name</th>
                <th>Description</th>
                <th>Animated</th>
                <th>Idle</th>
                <th>Hover</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              ${ALL_ICON_NAMES.map((name) => {
                const meta = metaFor(name);
                return html`
                  <tr>
                    <td>
                      <app-icon
                        name="${name}"
                        animate
                        label="${name}"
                      ></app-icon>
                    </td>
                    <td><code>${name}</code></td>
                    <td class="gallery-dim">${meta.desc}</td>
                    ${meta.idle || meta.hover
                      ? html`<td class="gallery-yes">Yes</td>`
                      : html`<td class="gallery-dim">No</td>`}
                    <td>${meta.idle ?? '—'}</td>
                    <td>${meta.hover ?? '—'}</td>
                    <td class="gallery-note">${meta.note ?? ''}</td>
                  </tr>
                `;
              })}
            </tbody>
          </table>
        `,
      );
    },
  },
];
