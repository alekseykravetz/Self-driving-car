import type { ExitPlan } from '../../simulation/flow/rushHourRun.js';
import { html, setHtml } from '../atoms/html.js';
import { readNumInput } from '../molecules/numInputRow.js';

/** The exits are lettered, because the worst places are numbered. */
export const exitLetter = (index: number): string =>
  String.fromCharCode(65 + index);

type ExitRow = Pick<ExitPlan, 'name' | 'cars'>;

/**
 * The list of city exits in the settings of `<rush-hour-panel>`: how many cars
 * leave by each, and the share the user gives it.
 */
export class RushHourExits {
  #list: HTMLElement;
  #shares: readonly number[] | null = null;
  #exits: readonly ExitRow[] = [];

  /** @param onChange - Called when the user has typed another share. */
  constructor(list: HTMLElement, onChange: () => void) {
    this.#list = list;
    list.addEventListener('change', () => {
      const inputs = [...list.querySelectorAll('input')];
      const before = this.#shares ?? [];
      this.#shares = inputs.map((input, i) =>
        Math.min(100, Math.max(0, readNumInput(input, before[i] ?? 0))),
      );
      this.#show();
      onChange();
    });
  }

  /** `null` = each car takes the nearest exit. */
  get shares(): readonly number[] | null {
    return this.#shares;
  }

  set shares(shares: readonly number[] | null) {
    this.#shares = shares;
    this.#show();
  }

  /** What each exit gets of the run on screen, in whole per cent. */
  get sharesNow(): number[] {
    const total = this.#exits.reduce((sum, { cars }) => sum + cars, 0);
    return this.#exits.map(({ cars }) =>
      total > 0 ? Math.round((cars / total) * 100) : 0,
    );
  }

  setExits(exits: readonly ExitRow[]): void {
    this.#exits = exits;
    if (this.#list.childElementCount !== exits.length) {
      setHtml(
        this.#list,
        html`${exits.map(
          (_, i) =>
            html`<li class="rush-exit">
              <span class="rush-exit-letter">${exitLetter(i)}</span>
              <bdi class="rush-exit-name"></bdi>
              <span class="rush-exit-cars"></span>
              <input
                type="number"
                class="rush-exit-share"
                min="0"
                max="100"
                step="any"
                aria-label="Share of exit ${exitLetter(i)}"
              />
            </li>`,
        )}`,
      );
    }
    this.#show();
  }

  #show(): void {
    this.#exits.forEach(({ name, cars }, i) => {
      const row = this.#list.children[i];
      row.querySelector('.rush-exit-name')!.textContent =
        name ?? 'Road without a name';
      row.querySelector('.rush-exit-cars')!.textContent =
        `${cars.toLocaleString('en-US')} cars`;
      const input = row.querySelector('input')!;
      input.hidden = this.#shares === null;
      input.value = String(this.#shares?.[i] ?? '');
    });
  }
}
