/** Seconds since midnight as "08:05:09", or "08:05" without the seconds. */
export function clockText(time: number, withSeconds = true): string {
  const parts = [time / 3600, (time / 60) % 60, time % 60];
  return parts
    .slice(0, withSeconds ? 3 : 2)
    .map((part) => String(Math.floor(part)).padStart(2, '0'))
    .join(':');
}
