import { clockText } from '../atoms/clockText.js';
import { html, setHtml } from '../atoms/html.js';

export interface TimePoint {
  /** Seconds since midnight. */
  time: number;
  value: number;
}

/** Another line to compare with. */
export interface ReferenceLine {
  points: readonly TimePoint[];
  name: string;
  /** What to call the chart's own line beside it. */
  ownName: string;
}

const HALF_HOUR = 1800;

/** The next round number: 1, 2 or 5 with zeros. */
function roundUp(value: number): number {
  const power = 10 ** Math.floor(Math.log10(Math.max(10, value)));
  return [1, 2, 5, 10].map((step) => step * power).find((v) => v >= value)!;
}

const numberText = (value: number): string => value.toLocaleString('en-US');

/**
 * <time-chart> — one number over the hours of a day, as a line. The line above
 * the plot names the highest point, or the one under the mouse; the arrow keys
 * and a finger move along the line as well.
 */
export class TimeChartElement extends HTMLElement {
  #points: readonly TimePoint[] = [];
  #reference: ReferenceLine | null = null;
  #from = 0;
  #to = HALF_HOUR;
  #top = 10;
  /** Index into the points; `null` = none is picked. */
  #picked: number | null = null;

  /** Rendered once: a reconnect keeps the DOM, state and listeners. */
  #rendered = false;

  connectedCallback(): void {
    if (this.#rendered) return;
    this.#rendered = true;
    const name = this.getAttribute('label') ?? '';
    setHtml(
      this,
      html`<div class="time-chart-head">
          <span class="time-chart-name">${name}</span>
          <output class="time-chart-readout"></output>
        </div>
        <div class="time-chart-legend" hidden>
          <span class="time-chart-key"></span>
          <span class="time-chart-key time-chart-key--reference"></span>
        </div>
        <div class="time-chart-body">
          <span class="time-chart-top"></span>
          <span class="time-chart-half"></span>
          <span class="time-chart-zero">0</span>
          <div class="time-chart-plot">
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path class="time-chart-area" />
              <path class="time-chart-reference" />
              <path class="time-chart-line" />
            </svg>
            <span class="time-chart-hair" hidden></span>
            <span class="time-chart-dot" hidden></span>
            <input
              type="range"
              min="0"
              max="0"
              value="0"
              aria-label="${name}"
            />
          </div>
          <span class="time-chart-from"></span>
          <span class="time-chart-to"></span>
        </div>`,
    );
    const slider = this.#slider;
    slider.addEventListener('input', () => this.#pick(Number(slider.value)));
    slider.addEventListener('blur', () => this.#pick(null));
    slider.addEventListener('pointermove', (e) => {
      const { left, width } = slider.getBoundingClientRect();
      const time = ((e.clientX - left) / width) * (this.#to - this.#from);
      this.#pick(this.#nearest(this.#from + time));
    });
    slider.addEventListener('pointerleave', () => this.#pick(null));
    this.#draw();
  }

  get #slider(): HTMLInputElement {
    return this.querySelector('input')!;
  }

  #find(part: string): HTMLElement {
    return this.querySelector<HTMLElement>(`.time-chart-${part}`)!;
  }

  /**
   * @param points - In the order of time.
   * @param from - Where the axis begins (seconds since midnight).
   * @param to - Where it ends at least; it grows by half hours.
   */
  setPoints(
    points: readonly TimePoint[],
    from: number,
    to: number,
    reference: ReferenceLine | null = null,
  ): void {
    const all = [...points, ...(reference?.points ?? [])];
    const last = Math.max(from, ...all.map(({ time }) => time));
    this.#points = points;
    this.#reference = reference;
    this.#from = from;
    this.#to =
      last > to ? from + Math.ceil((last - from) / HALF_HOUR) * HALF_HOUR : to;
    this.#top = roundUp(Math.max(0, ...all.map(({ value }) => value)));
    if (this.#picked !== null && this.#picked >= points.length) {
      this.#picked = null;
    }
    if (this.#rendered) this.#draw();
  }

  #pick(index: number | null): void {
    this.#picked = index !== null && this.#points[index] ? index : null;
    this.#showPicked();
  }

  #nearest(time: number): number {
    const later = this.#points.findIndex((point) => point.time >= time);
    if (later < 0) return this.#points.length - 1;
    if (later === 0) return 0;
    const before = time - this.#points[later - 1].time;
    return before < this.#points[later].time - time ? later - 1 : later;
  }

  /** Per cent of the plot, from the top left. */
  #place({ time, value }: TimePoint): { x: number; y: number } {
    return {
      x: ((time - this.#from) / (this.#to - this.#from)) * 100,
      y: 100 - (value / this.#top) * 100,
    };
  }

  #lineThrough(points: readonly TimePoint[]): string {
    return points
      .map((point) => this.#place(point))
      .map(({ x, y }, i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`)
      .join('');
  }

  #draw(): void {
    const places = this.#points.map((point) => this.#place(point));
    const line = this.#lineThrough(this.#points);
    const area = places.length
      ? `${line}L${places.at(-1)!.x.toFixed(2)} 100L${places[0].x.toFixed(2)} 100Z`
      : '';
    this.#find('line').setAttribute('d', line);
    this.#find('area').setAttribute('d', area);
    const { points = [], name = '', ownName = '' } = this.#reference ?? {};
    this.#find('reference').setAttribute('d', this.#lineThrough(points));
    this.#find('legend').hidden = this.#reference === null;
    const keys = this.querySelectorAll('.time-chart-key');
    keys[0].textContent = ownName;
    keys[1].textContent = name;
    this.#find('top').textContent = numberText(this.#top);
    this.#find('half').textContent = numberText(this.#top / 2);
    this.#find('from').textContent = clockText(this.#from, false);
    this.#find('to').textContent = clockText(this.#to, false);
    this.#slider.max = String(Math.max(0, this.#points.length - 1));
    this.#showPicked();
  }

  #showPicked(): void {
    const { length } = this.#points;
    const values = this.#points.map(({ value }) => value);
    const highest = values.indexOf(Math.max(...values));
    const index = this.#picked ?? highest;
    const isShown = length > 0 && values[index] > 0;
    const dot = this.#find('dot');
    const hair = this.#find('hair');
    dot.hidden = !isShown;
    hair.hidden = !isShown || this.#picked === null;
    let text = '';
    if (isShown) {
      const point = this.#points[index];
      const { x, y } = this.#place(point);
      dot.style.left = hair.style.left = `${x}%`;
      dot.style.top = `${y}%`;
      const when = `${numberText(point.value)} at ${clockText(point.time, false)}`;
      const other = this.#reference?.points.find(
        ({ time }) => Math.abs(time - point.time) < 30,
      );
      text =
        this.#picked === null
          ? `Most: ${when}`
          : other
            ? `${when} (${this.#reference!.name}: ${numberText(other.value)})`
            : when;
    }
    this.#find('readout').textContent = text;
    this.#slider.setAttribute('aria-valuetext', text);
  }
}

customElements.define('time-chart', TimeChartElement);
