import type { IconName } from '../atoms/iconRegistry.js';

export interface NumInputRowOptions {
  /** The id assigned to the `<input>` (also used as the buttons' data-target). */
  id: string;
  /** Human-readable label shown above the control. Omit for a bare row. */
  label?: string;
  /** Icon rendered before the label. */
  icon?: IconName;
  min?: number | string;
  max?: number | string;
  step?: number | string;
  /** Optional initial value for the `<input>`. */
  value?: number | string;
  title?: string;
  /** Render the compact `.num-input-row-sm` variant. */
  small?: boolean;
}

/**
 * Build the HTML for a labelled numeric input flanked by decrement / increment
 * buttons (the `.num-input-row` pattern used across the training panels).
 * Wire the buttons with {@link wireNumInputRows} after inserting the markup.
 */
export function numInputRowHtml(o: NumInputRowOptions): string {
  const attrs = [
    o.min !== undefined ? `min="${o.min}"` : '',
    o.max !== undefined ? `max="${o.max}"` : '',
    // `step="any"` disables native step-mismatch validation (whose popup is a
    // browser-default tooltip); the +/- buttons read the real step from data-step.
    o.step !== undefined ? `step="any" data-step="${o.step}"` : '',
    o.value !== undefined ? `value="${o.value}"` : '',
    o.title ? `title="${o.title}"` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const rowClass = o.small ? 'num-input-row num-input-row-sm' : 'num-input-row';
  const iconHtml = o.icon ? `<app-icon name="${o.icon}"></app-icon> ` : '';
  const row = `
      <div class="${rowClass}">
        <button type="button" class="num-btn num-btn-dec" data-target="${o.id}"><app-icon name="minus"></app-icon></button>
        <input type="number" id="${o.id}" ${attrs} />
        <button type="button" class="num-btn num-btn-inc" data-target="${o.id}"><app-icon name="plus"></app-icon></button>
      </div>`;
  if (o.label === undefined) return row;
  return `
    <div class="ctrl">
      <span class="ctrl-label">${iconHtml}${o.label}</span>${row}
    </div>`;
}

/**
 * Read a numeric `<input>`. Returns `fallback` when the element is missing or
 * its text is not a number. A typed 0 is a real value where the input allows
 * it (`min` ≤ 0, e.g. "0 AI cars") and falls back everywhere else, so an
 * emptied or zeroed field with a positive minimum still gets its default.
 */
export function readNumInput(
  input: Pick<HTMLInputElement, 'value' | 'min'> | null,
  fallback: number,
  isInt: boolean = false,
): number {
  if (!input) return fallback;
  const parsed = isInt ? parseInt(input.value, 10) : parseFloat(input.value);
  if (Number.isNaN(parsed)) return fallback;
  if (parsed === 0 && !(parseFloat(input.min) <= 0)) return fallback;
  return parsed;
}

/**
 * Attach click handlers to every `.num-btn` inside `root` so they step their
 * target `<input type="number">` by its `step`, clamped to `min`/`max`, and
 * dispatch a `change` event. Disabled inputs are ignored.
 */
export function wireNumInputRows(root: ParentNode): void {
  root.querySelectorAll<HTMLButtonElement>('.num-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.target;
      if (!targetId) return;
      const input = root.querySelector<HTMLInputElement>(`#${targetId}`);
      if (!input || input.disabled) return;
      const step = parseFloat(input.dataset.step ?? '') || 1;
      const min = parseFloat(input.min);
      const max = parseFloat(input.max);
      let val = parseFloat(input.value) || 0;
      val += btn.classList.contains('num-btn-inc') ? step : -step;
      if (!Number.isNaN(min)) val = Math.max(min, val);
      if (!Number.isNaN(max)) val = Math.min(max, val);
      input.value = String(parseFloat(val.toFixed(4)));
      input.dispatchEvent(new Event('change'));
    });
  });
}
