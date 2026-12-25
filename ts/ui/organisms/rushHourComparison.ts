import type {
  RunComparison,
  RunSummary,
} from '../../simulation/flow/runComparison.js';
import type { RushHourSettings } from '../../simulation/flow/rushHourRun.js';
import { clockText } from '../atoms/clockText.js';
import { html, setHtml } from '../atoms/html.js';

const countText = (count: number): string => count.toLocaleString('en-US');

/** The time all cars together lost. */
export function lostText(seconds: number): string {
  const hours = seconds / 3600;
  if (hours >= 10) return `${countText(Math.round(hours))} h`;
  return hours >= 1
    ? `${hours.toFixed(1)} h`
    : `${Math.round(seconds / 60)} min`;
}

/** What is special about a run, in one line. */
export function settingsText(settings: RushHourSettings): string {
  const { areaPerCar, windowStart, windowEnd, windowPeak, peakShape } =
    settings;
  const closed = settings.closedRoads.length;
  return [
    `${clockText(windowStart, false)}–${clockText(windowEnd, false)}`,
    peakShape === 'even'
      ? 'no peak'
      : `${peakShape === 'sharp' ? 'sharp ' : ''}peak at ${clockText(windowPeak, false)}`,
    `${areaPerCar} m² per car`,
    settings.exitShares
      ? `exit shares ${settings.exitShares.join(' / ')}`
      : 'nearest exits',
    closed > 0 ? `${closed} closed road${closed === 1 ? '' : 's'}` : '',
  ]
    .filter((part) => part)
    .join(', ');
}

/** How much more or less than before, e.g. ` (−12%)`. */
function changeText(before: number, now: number): string {
  if (before <= 0) return '';
  const percent = Math.round((now / before - 1) * 100);
  if (percent === 0) return ' (same)';
  return ` (${percent > 0 ? '+' : '−'}${Math.abs(percent)}%)`;
}

const ROWS: { name: string; show: (run: RunSummary) => string }[] = [
  { name: 'Cars', show: ({ cars }) => countText(cars) },
  { name: 'Time lost', show: ({ lostSeconds }) => lostText(lostSeconds) },
  {
    name: 'Lost per car',
    show: ({ lostPerCar }) => `${(lostPerCar / 60).toFixed(1)} min`,
  },
  {
    name: 'Most on the road',
    show: ({ mostDriving }) => countText(mostDriving),
  },
  { name: 'Left the city', show: ({ arrived }) => countText(arrived) },
  {
    name: 'Last car left',
    show: ({ lastArrivalAt }) =>
      lastArrivalAt === null ? '—' : clockText(lastArrivalAt, false),
  },
];

/** Fills the table that sets the kept run beside the one on screen. */
export function showComparison(
  table: HTMLElement,
  { until, kept, current }: RunComparison,
): void {
  setHtml(
    table,
    html`<caption>
        ${until === null
          ? 'Both from the first car to the last'
          : `Both until ${clockText(until, false)}`}
      </caption>
      <thead>
        <tr>
          <td></td>
          <th scope="col">Kept</th>
          <th scope="col">This run</th>
        </tr>
      </thead>
      <tbody>
        ${ROWS.map(
          ({ name, show }) =>
            html`<tr>
              <th scope="row">${name}</th>
              <td>${show(kept)}</td>
              <td>
                ${show(current)}${name === 'Time lost'
                  ? changeText(kept.lostSeconds, current.lostSeconds)
                  : ''}
              </td>
            </tr>`,
        )}
      </tbody>`,
  );
}
