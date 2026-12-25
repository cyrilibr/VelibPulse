import type { Problem, ReplaySlot } from './api';
import { clock } from './format';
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
export const isWeekend = (t: string) => dayName(t).startsWith('S');
/** The same time of day on the last earlier day of the same kind: a Monday is compared with the Friday before, not with a Sunday. -1 if outside the record. */
export function likeDay(slots: ReplaySlot[], index: number): number {
  const now = slots[index]?.slot;
  return now ? slots.findLastIndex((s, i) => i < index && clock(s.slot) === clock(now) && isWeekend(s.slot) === isWeekend(now)) : -1;
}

/** A first moment to compare with: the same time on the last day of the same kind if that was captured, else the capture closest to it. -1 if there is no other. */
export function suggest(slots: ReplaySlot[], index: number): number {
  const like = likeDay(slots, index), aim = like >= 0 ? Date.parse(slots[like]!.slot) : Date.parse(slots[index]?.slot ?? '') - 86_400_000;
  let best = -1;
  slots.forEach((s, i) => { if (i !== index && hasRows(s) && (best < 0 || Math.abs(Date.parse(s.slot) - aim) < Math.abs(Date.parse(slots[best]!.slot) - aim))) best = i; });
  return best;
}

export interface Rate { hits: number; checks: number }
/** One station's usable checks by hour of the day: weekdays first, then weekends. Gaps, closures and old data are in neither number. */
export function byHour(trend: Trend, slots: ReplaySlot[], problem: Problem): [Rate[], Rate[]] {
  const out: [Rate[], Rate[]] = [[], []].map(() => Array.from({ length: 24 }, () => ({ hits: 0, checks: 0 }))) as [Rate[], Rate[]];
  slots.forEach((s, i) => { const m = moment(trend[i], problem); if (!isCheck(m)) return; const c = out[isWeekend(s.slot) ? 1 : 0][Number(clock(s.slot).slice(0, 2))]!; c.checks++; if (isHit(m, problem)) c.hits++; });
  return out;
}

/** The highest share of stations without what is needed, over the slots given. -1 if there was no shortage. A capture that came in incomplete cannot win. */
export const worst = (slots: ReplaySlot[], problem: Problem) => slots.reduce((a, s, i) => { const v = (x: ReplaySlot) => x[`${problem}_hits`] / (x[`${problem}_checks`] || Infinity); return hasRows(s) && !s.partial && v(s) > (a < 0 ? 0 : v(slots[a]!)) ? i : a; }, -1);
/** The last calm capture in the twelve hours before: where a shortage came from. -1 if there is none. */
export function calmBefore(slots: ReplaySlot[], index: number, problem: Problem): number {
  const v = (s: ReplaySlot) => s[`${problem}_hits`] / s[`${problem}_checks`];
  let best = -1;
  for (let i = index - 1; i >= Math.max(0, index - 48); i--) if (hasRows(slots[i]) && slots[i]![`${problem}_checks`] && (best < 0 || v(slots[i]!) < v(slots[best]!))) best = i;
  return best;
}
