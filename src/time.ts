export const MIN = 60_000;
export const DAY = 24 * 60 * MIN;
export const TZ = 'Australia/Sydney';

/** "7:26": 12-hour clock in Sydney time, no am/pm (matches the design). */
export const clock = (t: number) =>
  new Intl.DateTimeFormat('en-AU', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hourCycle: 'h12' })
    .formatToParts(t)
    .filter(p => p.type !== 'dayPeriod')
    .map(p => p.value)
    .join('')
    .trim();

export const mins = (ms: number) => Math.round(ms / MIN);

/** Date and time fields in the form the trip planner wants. */
export function sydneyParams(time: number) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-AU', {
      timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(time).map(x => [x.type, x.value]),
  );
  return { itdDate: p.year + p.month + p.day, itdTime: p.hour + p.minute };
}

export const dayKey = (t: number) => sydneyParams(t).itdDate;

export const shortDate = (t: number) =>
  new Intl.DateTimeFormat('en-AU', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' }).format(t);

/** An "HH:MM" clock time as a moment: a time already past today means tomorrow. */
export function timeToday(hhmm: string, now = Date.now()): number {
  const base = Math.floor(now / MIN) * MIN;
  const { itdTime } = sydneyParams(base);
  const [h, m] = hhmm.split(':').map(Number);
  let diff = h * 60 + m - (Number(itdTime.slice(0, 2)) * 60 + Number(itdTime.slice(2)));
  if (diff < -5) diff += 24 * 60;
  return base + diff * MIN;
}

/** "14 min", "Now", "16 min ago". */
export function relative(t: number, now: number): string {
  const m = mins(t - now);
  if (m === 0) return 'Now';
  if (m < 0) return m <= -60 ? `${Math.floor(-m / 60)} h ${-m % 60} min ago` : `${-m} min ago`;
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}
