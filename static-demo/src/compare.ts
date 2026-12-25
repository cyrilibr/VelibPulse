import type { Problem, ReplaySlot, Station } from './api';
import { clock, dateOf } from './format';
import { isCheck, isHit, moment, type Moment } from './moment';
import { hasRows, type Trend } from './replay';

/** What two observations of one station say about each other. Nothing is said about the time in between. */
export type Change = 'lost' | 'back' | 'still' | 'fine' | 'unknown';
export const CHANGES: Change[] = ['lost', 'back', 'still', 'fine', 'unknown'];

/** Both observations must be usable. A closed, outdated or uncaptured station has not changed: it cannot be compared. */
export function change(was: Moment, now: Moment, problem: Problem): Change {
  if (!isCheck(was) || !isCheck(now)) return 'unknown';
  const before = isHit(was, problem), after = isHit(now, problem);
  return before ? (after ? 'still' : 'back') : after ? 'lost' : 'fine';
}

/** Why a pair cannot be compared. Counted once per station, the weakest evidence first. */
export type Why = 'missing' | 'stale' | 'closed';
export const why = (was: Moment, now: Moment): Why => (was.kind === 'missing' || now.kind === 'missing' ? 'missing' : was.kind === 'stale' || now.kind === 'stale' ? 'stale' : 'closed');

export const elapsed = (from: string, to: string) => {
  const min = Math.round(Math.abs(Date.parse(to) - Date.parse(from)) / 60_000), d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
  return [d && `${d} ${d === 1 ? 'day' : 'days'}`, h && `${h} h`, m && `${m} min`].filter(Boolean).join(' ') || 'no time';
};

const weekday = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', weekday: 'long' });
export const dayName = (t: string) => weekday.format(new Date(t));
const FIXED = ['01-01', '05-01', '05-08', '07-14', '08-15', '11-01', '11-11', '12-25'];
/** Easter Sunday, by the Gregorian rule of Meeus, Jones and Butcher. */
function easter(y: number): number {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return Date.UTC(y, Math.floor(n / 31) - 1, (n % 31) + 1);
}
/** One of the eleven public holidays of France. A test holds this against dbt/seeds/french_public_holidays.csv, which the published tables use. */
export const isHoliday = (date: string) => FIXED.includes(date.slice(5)) || [1, 39, 50].includes((Date.parse(date) - easter(Number(date.slice(0, 4)))) / 86_400_000);
/** A weekend or a public holiday: nobody commutes. Takes a Paris date, YYYY-MM-DD. */
export const isDayOff = (date: string) => [0, 6].includes(new Date(date).getUTCDay()) || isHoliday(date);
const off = (slot: string) => isDayOff(dateOf(slot));
/** The same time of day on the last earlier day of the same kind: a Monday is compared with the Friday before, not with a Sunday. -1 if outside the record. */
export function likeDay(slots: ReplaySlot[], index: number): number {
  const now = slots[index]?.slot;
  return now ? slots.findLastIndex((s, i) => i < index && clock(s.slot) === clock(now) && off(s.slot) === off(now)) : -1;
}

/** A first moment to compare with: the same time on the last day of the same kind if that was captured, else the capture closest to it. -1 if there is no other.
 *  An old or repeated answer has rows, but no station in it can be compared, so it is never suggested. */
export function suggest(slots: ReplaySlot[], index: number): number {
  const like = likeDay(slots, index), aim = like >= 0 ? Date.parse(slots[like]!.slot) : Date.parse(slots[index]?.slot ?? '') - 86_400_000;
  let best = -1;
  slots.forEach((s, i) => { if (i !== index && s.status === 'captured' && s.stations !== 0 && (best < 0 || Math.abs(Date.parse(s.slot) - aim) < Math.abs(Date.parse(slots[best]!.slot) - aim))) best = i; });
  return best;
}

export interface Rate { hits: number; checks: number }
/** One station's usable checks by hour of the day: working days first, then weekends with public holidays. Gaps, closures and old data are in neither number. */
export function byHour(trend: Trend, slots: ReplaySlot[], problem: Problem): [Rate[], Rate[]] {
  const out: [Rate[], Rate[]] = [[], []].map(() => Array.from({ length: 24 }, () => ({ hits: 0, checks: 0 }))) as [Rate[], Rate[]];
  slots.forEach((s, i) => { const m = moment(trend[i], problem); if (!isCheck(m)) return; const c = out[off(s.slot) ? 1 : 0][Number(clock(s.slot).slice(0, 2))]!; c.checks++; if (isHit(m, problem)) c.hits++; });
  return out;
}

export const ENOUGH = 8; // checks: two full hours. One bad quarter of an hour must not name an hour.
/** The hour with the highest share of shortages, among hours with enough checks. null: none of those had one, which says nothing about the others. */
export const hardest = (sets: Rate[][]) => sets.flatMap((s, d) => s.map((c, h) => ({ ...c, d, h }))).filter((c) => c.checks >= ENOUGH && c.hits)
  .reduce<(Rate & { d: number; h: number }) | null>((a, c) => (!a || c.hits / c.checks > a.hits / a.checks ? c : a), null);

/** The ranking order of docs/metrics.md: the rate, then more affected checks, then the lower station number. `best` turns the rate round, not the ties. */
export const byRate = (problem: Problem, best = false) => ({ [problem]: a, id }: Station, { [problem]: b, id: other }: Station) =>
  (best ? 1 : -1) * (a.hits / a.checks - b.hits / b.checks) || b.hits - a.hits || Number(id) - Number(other);

/** The highest share of stations without what is needed, over the slots given. -1 if there was no shortage. A capture that came in incomplete cannot win. */
export const worst = (slots: ReplaySlot[], problem: Problem) => slots.reduce((a, s, i) => { const v = (x: ReplaySlot) => x[`${problem}_hits`] / (x[`${problem}_checks`] || Infinity); return hasRows(s) && !s.partial && v(s) > (a < 0 ? 0 : v(slots[a]!)) ? i : a; }, -1);
/** The last calm capture in the twelve hours before: where a shortage came from. -1 if there is none. */
export function calmBefore(slots: ReplaySlot[], index: number, problem: Problem): number {
  const v = (s: ReplaySlot) => s[`${problem}_hits`] / s[`${problem}_checks`];
  let best = -1;
  for (let i = index - 1; i >= Math.max(0, index - 48); i--) if (hasRows(slots[i]) && slots[i]![`${problem}_checks`] && (best < 0 || v(slots[i]!) < v(slots[best]!))) best = i;
  return best;
}
