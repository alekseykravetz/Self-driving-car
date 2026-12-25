// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { TimeChartElement } from '../../../ts/ui/molecules/timeChart.js';

const EIGHT = 8 * 3600;
const POINTS = [0, 400, 1234, 300].map((value, i) => ({
  time: EIGHT + i * 60,
  value,
}));

describe('<time-chart>', () => {
  let chart: TimeChartElement;
  const text = (part: string): string | null =>
    chart.querySelector(`.time-chart-${part}`)!.textContent;
  const slider = (): HTMLInputElement => chart.querySelector('input')!;

  beforeEach(() => {
    chart = new TimeChartElement();
    chart.setAttribute('label', 'Cars');
    document.body.replaceChildren(chart);
  });

  it('is empty but labelled without points', () => {
    chart.setPoints([], EIGHT, EIGHT + 3600);
    expect(text('name')).toBe('Cars');
    expect(text('readout')).toBe('');
    expect(text('from')).toBe('08:00');
    expect(text('to')).toBe('09:00');
    expect(chart.querySelector('path')!.getAttribute('d')).toBe('');
  });

  it('names the highest point, under a round top', () => {
    chart.setPoints(POINTS, EIGHT, EIGHT + 3600);
    expect(text('readout')).toBe('Most: 1,234 at 08:02');
    expect(text('top')).toBe('2,000');
    expect(text('half')).toBe('1,000');
  });

  it('reads the point the arrow keys move to, until they leave', () => {
    chart.setPoints(POINTS, EIGHT, EIGHT + 3600);
    slider().value = '1';
    slider().dispatchEvent(new Event('input'));
    expect(text('readout')).toBe('400 at 08:01');
    expect(slider().getAttribute('aria-valuetext')).toBe('400 at 08:01');
    slider().dispatchEvent(new Event('blur'));
    expect(text('readout')).toBe('Most: 1,234 at 08:02');
  });

  it('forgets a picked point that a new run does not have', () => {
    chart.setPoints(POINTS, EIGHT, EIGHT + 3600);
    slider().value = '3';
    slider().dispatchEvent(new Event('input'));
    chart.setPoints(POINTS.slice(0, 2), EIGHT, EIGHT + 3600);
    expect(text('readout')).toBe('Most: 400 at 08:01');
  });

  it('grows by half hours when the day goes on', () => {
    const late = { time: EIGHT + 3700, value: 5 };
    chart.setPoints([...POINTS, late], EIGHT, EIGHT + 3600);
    expect(text('to')).toBe('09:30');
  });
});

describe('<time-chart> with a second line', () => {
  it('names both lines, fits both, and reads both at once', () => {
    const chart = new TimeChartElement();
    document.body.replaceChildren(chart);
    const text = (part: string): string =>
      chart.querySelector(`.time-chart-${part}`)!.textContent!;
    const legend = chart.querySelector<HTMLElement>('.time-chart-legend')!;
    chart.setPoints(POINTS, EIGHT, EIGHT + 3600);
    expect(legend.hidden).toBe(true);
    const points = [0, 3000, 4000].map((value, i) => ({
      time: EIGHT + i * 60,
      value,
    }));
    chart.setPoints(POINTS, EIGHT, EIGHT + 3600, {
      points,
      name: 'Kept',
      ownName: 'This run',
    });
    expect(legend.hidden).toBe(false);
    expect(legend.textContent).toMatch(/This run\s*Kept/);
    expect(text('top')).toBe('5,000');
    expect(text('readout')).toBe('Most: 1,234 at 08:02');
    const slider = chart.querySelector('input')!;
    slider.value = '1';
    slider.dispatchEvent(new Event('input'));
    expect(text('readout')).toBe('400 at 08:01 (Kept: 3,000)');
    slider.value = '3';
    slider.dispatchEvent(new Event('input'));
    expect(text('readout')).toBe('300 at 08:03');
  });
});
