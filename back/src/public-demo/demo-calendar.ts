import { localDayStart, localParts } from 'src/discovery/discovery-rules';

const HOUR = 3_600_000;
export const DEMO_WINDOW_DAYS = 30;
export const DEMO_EVENT_TARGET = 24;

export interface DemoDate {
  key: string;
  start: Date;
  end: Date;
  series: number;
}

export function futureDemoDates(
  now: Date,
  taken: Set<string>,
  upcoming: number,
) {
  const preferred: DemoDate[] = [];
  const reserve: DemoDate[] = [];
  const limit = localDayStart(now, DEMO_WINDOW_DAYS);
  for (let offset = 1; offset < DEMO_WINDOW_DAYS; offset++) {
    // À 14 h locales même le lendemain d'un changement d'heure (ancre au prochain minuit).
    const start = new Date(
      localDayStart(now, offset + 1).getTime() - 10 * HOUR,
    );
    if (start <= now || start >= limit) continue;
    const { year, month, day } = localParts(start);
    const date = new Date(Date.UTC(year, month - 1, day));
    const key = `calendar-${date.toISOString().slice(0, 10)}`;
    if (taken.has(key)) continue;
    const series = Math.floor(date.getTime() / (24 * HOUR));
    const list = series % 5 === 0 ? reserve : preferred;
    list.push({
      key,
      start,
      end: new Date(start.getTime() + 4 * HOUR),
      series,
    });
  }
  return [...preferred, ...reserve]
    .slice(0, Math.max(0, DEMO_EVENT_TARGET - upcoming))
    .sort((a, b) => a.start.getTime() - b.start.getTime());
}

export function initialDemoDates(now: Date): DemoDate[] {
  return [12, 9, 7, 5, 3, 1, 0].map((daysAgo, series) => {
    const day = localDayStart(now, -daysAgo);
    const start = daysAgo
      ? new Date(day.getTime() + 10 * HOUR)
      : new Date(now.getTime() - HOUR);
    const end = new Date(start.getTime() + 4 * HOUR);
    return { key: `initial-${series}`, start, end, series };
  });
}
