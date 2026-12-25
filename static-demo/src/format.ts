import type { Hour, Period, Problem, Reading } from './api';

const PARIS = 'Europe/Paris';
const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: PARIS, ...o });
const dateTime = fmt({ day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const time = fmt({ hour: '2-digit', minute: '2-digit' });
const dayName = fmt({ weekday: 'short', day: 'numeric', month: 'short' });
const count = new Intl.NumberFormat('en-GB');

export const n = (x: number) => count.format(x);
export const at = (t: string | null) => (t ? dateTime.format(new Date(t)) : 'never');
export const clock = (t: string) => time.format(new Date(t));
export const day = (t: string | Date) => dayName.format(new Date(t));
const isoDay = new Intl.DateTimeFormat('en-CA', { timeZone: PARIS });
/** The Paris date of a moment, as YYYY-MM-DD. */
export const dateOf = (t: string) => isoDay.format(new Date(t));

/** A share as text. Never rounds a real share to 0% or 100%, because both would claim something untrue. */
export function pct(num: number, den = 1): string {
  if (!den) return 'no data';
  const p = (100 * num) / den;
  if (num > 0 && p < 0.05) return 'under 0.1%';
  if (num < den && p > 99.95) return 'over 99.9%';
  return `${p.toFixed(1).replace(/\.0$/, '')}%`;
}

export function ago(t: string | null, now: string): string {
  if (!t) return 'never';
  const min = Math.round((Date.parse(now) - Date.parse(t)) / 60000);
  if (min < 1) return 'just now';
  if (min < 90) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h} hours ago` : `${Math.round(h / 24)} days ago`;
}

export const PROBLEMS: Record<Problem, { ask: string; found: string; hit: string; other: string }> = {
  bikes: { ask: 'no bike to rent', found: 'found no bike', hit: 'empty', other: 'bikes' },
  docks: { ask: 'no free dock', found: 'found no free dock', hit: 'full', other: 'docks' },
};
export const PERIODS: Record<Period, { ask: string; meaning: string }> = {
  commute: { ask: 'in weekday commutes', meaning: 'Working days, 07:00 to 10:00 and 16:00 to 19:00, without public holidays.' },
  commute_am: { ask: 'in the morning commute', meaning: 'Working days, 07:00 to 10:00, without public holidays.' },
  commute_pm: { ask: 'in the evening commute', meaning: 'Working days, 16:00 to 19:00, without public holidays.' },
  all: { ask: 'at any hour', meaning: 'Every hour of every day since collection began.' },
  working_day: { ask: 'on working days', meaning: 'Monday to Friday, all hours, without public holidays.' },
  weekend: { ask: 'at weekends', meaning: 'Saturday and Sunday, all hours, without public holidays.' },
  public_holiday: { ask: 'on public holidays', meaning: 'French public holidays, all hours.' },
};

/** Step 0 to 5 on the map scale. Zero has its own step: "never seen" is a different statement from "rarely". */
export const STEPS = ['Never', 'Up to 10%', '10 to 25%', '25 to 50%', '50 to 75%', 'Over 75%'];
export function step(rate: number): number {
  return rate <= 0 ? 0 : rate <= 0.1 ? 1 : rate <= 0.25 ? 2 : rate <= 0.5 ? 3 : rate <= 0.75 ? 4 : 5;
}

/** Step 0 to 5 of the coral scale, the same everywhere: never, under 2%, to 10%, to 25%, to 50%, over. */
export const TINTS = ['Never', 'Under 2%', '2 to 10%', '10 to 25%', '25 to 50%', 'Over 50%'];
export const tint = (rate: number) => (rate <= 0 ? 0 : rate < 0.02 ? 1 : rate <= 0.1 ? 2 : rate <= 0.25 ? 3 : rate <= 0.5 ? 4 : 5);

export interface Cell { expected: number; fresh: number; hits: number; checks: number }
/** One row per Paris day, 24 cells each. The repeated hour of the October clock change is summed into one cell. */
export function byDay(hours: Hour[], problem: Problem): { day: string; cells: (Cell | null)[] }[] {
  const days = new Map<string, (Cell | null)[]>();
  for (const h of hours) {
    const row = days.get(h.day) ?? Array<Cell | null>(24).fill(null);
    days.set(h.day, row);
    const c = row[h.hour] ?? { expected: 0, fresh: 0, hits: 0, checks: 0 };
    row[h.hour] = {
      expected: c.expected + h.expected,
      fresh: c.fresh + h.fresh,
      hits: c.hits + h[`${problem}_hits`],
      checks: c.checks + h[`${problem}_checks`],
    };
  }
  return [...days].map(([d, cells]) => ({ day: d, cells }));
}

export const READING: Record<Reading['state'], string> = {
  valid: 'Usable',
  missing: 'No capture, or station absent from it',
  stale: 'Station data too old',
  closed: 'Station not in service',
  not_renting: 'Station not renting bikes',
  not_returning: 'Station not taking bikes back',
};

/** Runs of usable readings as [first, last] indexes. Lines and areas are drawn per run, so they never cross a gap. */
export function runs(readings: Reading[]): [number, number][] {
  const out: [number, number][] = [];
  readings.forEach((r, i) => {
    if (r.state !== 'valid') return;
    const last = out.at(-1);
    if (last && last[1] === i - 1) last[1] = i;
    else out.push([i, i]);
  });
  return out;
}
