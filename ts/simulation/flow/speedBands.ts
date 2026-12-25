/**
 * How freely a car drives, as a colour: its speed as a share of the speed of
 * the road. A few fixed colours, because every car colour is a sprite of its
 * own (`ts/car/rendering/carRenderer.ts`).
 */
export interface SpeedBand {
  color: string;
  label: string;
  /** Smallest share of the road's speed that is still in this band. */
  from: number;
}

/** From standing to free. */
export const SPEED_BANDS: readonly SpeedBand[] = [
  { color: '#e5342f', label: 'Standing or crawling', from: 0 },
  { color: '#ff9330', label: 'Slow', from: 0.15 },
  { color: '#ffe14d', label: 'Held up a little', from: 0.45 },
  { color: '#4fd8ff', label: 'Driving freely', from: 0.75 },
];

/** Index into `SPEED_BANDS`. */
export function speedBand(speed: number, roadSpeed: number): number {
  const share = speed / roadSpeed;
  let band = SPEED_BANDS.length - 1;
  while (band > 0 && share < SPEED_BANDS[band].from) band--;
  return band;
}
