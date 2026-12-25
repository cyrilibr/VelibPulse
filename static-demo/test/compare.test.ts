import { expect, it } from 'vitest';
import type { Reading, ReplaySlot } from '../src/api';
import { byHour, calmBefore, change, elapsed, likeDay, suggest, why, worst } from '../src/compare';
import { tint } from '../src/format';
import type { Mark } from '../src/field';
import type { Kind, Moment } from '../src/moment';
import { closest } from '../src/StationPanel';
import { BASE, bars, draw } from '../src/Thread';

const KINDS: Kind[] = ['available', 'empty', 'full', 'closed', 'stale', 'missing'];
const m = (kind: Kind, bikes: number | null = 1, docks: number | null = 1): Moment => ({ kind, bikes, docks, mechanical: bikes, ebike: 0 });

it('names every pair of states, and never calls a gap a change', () => {
  const table = KINDS.map((a) => KINDS.map((b) => change(m(a), m(b), 'bikes')));
  expect(table).toEqual([
    ['fine', 'lost', 'fine', 'unknown', 'unknown', 'unknown'],
    ['back', 'still', 'back', 'unknown', 'unknown', 'unknown'],
    ['fine', 'lost', 'fine', 'unknown', 'unknown', 'unknown'], // full of bikes is good news for somebody who wants one
    ...Array(3).fill(Array(6).fill('unknown')),
  ]);
  expect(change(m('available'), m('full'), 'docks')).toBe('lost');
  expect(change(m('available'), m('empty'), 'docks')).toBe('fine');
});

it('gives the weakest evidence as the reason', () => {
  expect(why(m('missing'), m('closed'))).toBe('missing');
  expect(why(m('closed'), m('stale'))).toBe('stale');
  expect(why(m('available'), m('closed'))).toBe('closed');
});

it('says how far apart two moments are, across a clock change too', () => {
  expect(elapsed('2026-11-08T07:00Z', '2026-11-09T07:00Z')).toBe('1 day');
  expect(elapsed('2026-11-09T07:00Z', '2026-11-07T04:45Z')).toBe('2 days 2 h 15 min');
  expect(elapsed('2026-10-24T22:00Z', '2026-10-25T22:45Z')).toBe('1 day 45 min');
});

const slot = (h: number, status = 'captured', hits = 0) => ({ slot: new Date(Date.UTC(2026, 10, 1, h)).toISOString(), status, bikes_hits: hits, bikes_checks: status === 'captured' ? 10 : 0 }) as ReplaySlot; // 1 November 2026 is a Sunday
it('suggests the same time on the last day of the same kind, or the closest capture, but never a gap or the same moment', () => {
  const days = Array.from({ length: 24 * 9 }, (_, h) => slot(h));
  const at = (day: number, h = 8) => (day - 1) * 24 + h;
  expect(suggest(days, at(3))).toBe(at(2)); // Tuesday with Monday
  expect(suggest(days, at(9))).toBe(at(6)); // Monday with the Friday before
  expect(suggest(days, at(7))).toBe(at(1)); // Saturday with the Sunday before
  expect(likeDay(days, at(2))).toBe(-1); // no working day before the first Monday
  expect(suggest(days, at(2))).toBe(at(1)); // so the day before has to do
  days[at(6)] = slot(at(6), 'missed');
  expect(suggest(days, at(9))).toBe(at(6) - 1);
  expect(suggest([slot(0), slot(1)], 1)).toBe(0);
  expect(suggest([slot(0)], 0)).toBe(-1);
  expect(suggest([slot(0, 'missed'), slot(1)], 1)).toBe(-1);
});

it('finds the worst capture and the calm one before it, and neither in a gap', () => {
  const all = [slot(0, 'captured', 1), slot(1, 'missed'), slot(2, 'captured', 0), slot(3, 'captured', 4), slot(4, 'captured', 9), slot(5, 'captured', 9)];
  expect(worst(all, 'bikes')).toBe(4); // the first of two equals
  expect(calmBefore(all, 4, 'bikes')).toBe(2);
  expect(worst([slot(0), slot(1, 'missed')], 'bikes')).toBe(-1);
  expect(worst([slot(0, 'captured', 2), { ...slot(1, 'captured', 9), partial: true }], 'bikes')).toBe(0); // half a capture proves nothing about the city
  expect(calmBefore(all, 0, 'bikes')).toBe(-1);
});

it('sorts one station by hour of the Paris day, weekdays apart from weekends, without what cannot be judged', () => {
  const slots = [slot(23), slot(24 + 7), slot(24 + 7), slot(24 + 7), slot(24 + 7)]; // Monday 00:00 and 08:00 in Paris
  const row = (bikes: number, state: Reading['state'] = 'valid') => ({ bikes, docks: 5, mechanical: bikes, ebike: 0, state }) as Reading;
  const [week, end] = byHour([row(0), row(0), row(3), row(0, 'stale'), undefined], slots, 'bikes');
  expect(week[0]).toEqual({ hits: 1, checks: 1 });
  expect(week[8]).toEqual({ hits: 1, checks: 2 });
  expect(end.every((c) => c.checks === 0)).toBe(true);
});

it('keeps never apart from rarely on the coral scale', () => {
  expect([0, 0.0001, 0.02, 0.1, 0.1001, 0.25, 0.5, 0.51].map(tint)).toEqual([0, 1, 2, 2, 3, 3, 4, 5]);
});

it('offers only nearby stations that can help right now', () => {
  const at = (id: string, lon: number, kind: Kind): Mark => ({ id, name: id, lon, lat: 48.86, m: m(kind) });
  const near = closest([at('me', 2.35, 'empty'), at('shut', 2.3501, 'closed'), at('none', 2.3502, 'empty'), at('unknown', 2.3503, 'missing'), at('far', 2.36, 'available'), at('close', 2.351, 'full')], { id: 'me', lon: 2.35, lat: 48.86 }, 'bikes');
  expect(near.map((x) => x.s.id)).toEqual(['close', 'far']);
  expect(near[0]!.metres).toBeCloseTo(73, 0);
});

it('draws old data as its own thing: neither a value nor a gap', () => {
  const s = (status: string) => ({ status, bikes_hits: 0, bikes_checks: 0, docks_hits: 0, docks_checks: 0 }) as ReplaySlot;
  const view = bars([s('missed'), s('stale'), s('frozen')], { key: '', from: 0, to: 3, offset: 0, columns: 3 }, undefined, false, 0.5), p = draw(view);
  expect(view.map((b) => b.gap)).toEqual([true, false, false]);
  expect(p.old.match(/M/g)).toHaveLength(4);
  expect(p.up + p.down + p.off + p.zero).toBe('');
});

it('draws no bar, no base and no value for a gap', () => {
  const s = (hits: number, checks: number) => ({ bikes_hits: hits, bikes_checks: checks, docks_hits: 0, docks_checks: checks }) as ReplaySlot;
  const view = bars([s(5, 10), s(0, 0), s(0, 10)], { key: '', from: 0, to: 3, offset: 0, columns: 3 }, undefined, false, 0.5);
  expect(view.map((b) => b.gap)).toEqual([false, true, false]);
  const p = draw(view);
  expect(p.up.match(/M/g)).toHaveLength(1); // zero hits is a base line without a bar
  expect(p.base).toBe(`M0 ${BASE - 1}h1v2h-1zM2 ${BASE - 1}h1v2h-1z`);
});
