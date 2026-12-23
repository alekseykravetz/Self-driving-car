import type { IconName } from '../atoms/iconRegistry.js';

/**
 * The inside of a `.menu-row` (a button or label in a tool menu): icon, name
 * and, where useful, one line of explanation. The row's radio or switch mark
 * is drawn by CSS from `data-mark` and the `.active` class. The arguments are
 * constants of the templates, never data.
 */
export function menuRowContent(
  icon: IconName,
  name: string,
  hint?: string,
): string {
  const hintHtml = hint ? `<span class="menu-row-hint">${hint}</span>` : '';
  return `<app-icon name="${icon}"></app-icon>
          <span class="menu-row-text"><span class="menu-row-name">${name}</span>${hintHtml}</span>`;
}
