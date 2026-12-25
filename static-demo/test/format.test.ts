import type { Hour, Reading } from '../src/api';
import { ago, byDay, pct, runs, step } from '../src/format';

test('a share is never rounded into an untrue 0% or 100%', () => {
  expect(pct(0, 50)).toBe('0%');
  expect(pct(1, 9000)).toBe('under 0.1%');
  expect(pct(8999, 9000)).toBe('over 99.9%');
  expect(pct(9000, 9000)).toBe('100%');
  expect(pct(205, 8981)).toBe('2.3%');
  expect(pct(0, 0)).toBe('no data');
});

test('zero has its own map step', () => {
  expect([0, 0.001, 0.1, 0.2, 0.5, 0.75, 1].map(step)).toEqual([0, 1, 1, 2, 3, 4, 5]);
});

test('ages', () => {
  const now = '2026-12-25T12:00:00Z';
  expect(ago(null, now)).toBe('never');
  expect(ago('2026-12-25T11:59:40Z', now)).toBe('just now');
  expect(ago('2026-12-25T11:15:00Z', now)).toBe('45 min ago');
  expect(ago('2026-12-23T11:00:00Z', now)).toBe('2 days ago');
});

test('lines stop at every gap', () => {
  const r = (state: Reading['state']) => ({ state }) as Reading;
  expect(runs(['valid', 'valid', 'missing', 'valid', 'stale', 'closed', 'valid'].map((s) => r(s as Reading['state'])))).toEqual([[0, 1], [3, 3], [6, 6]]);
  expect(runs([])).toEqual([]);
});

test('hours: both 02:00 hours of the October change are summed, a due hour without data stays visible', () => {
  const h = (hour: number, expected: number, hits: number, checks: number): Hour => ({ day: '2026-10-25', hour, expected, fresh: checks ? expected : 0, bikes_hits: hits, bikes_checks: checks, docks_hits: 0, docks_checks: checks });
  const [day] = byDay([h(2, 4, 1, 10), h(2, 4, 3, 10), h(5, 4, 0, 0)], 'bikes');
  expect(day!.cells[2]).toEqual({ expected: 8, fresh: 8, hits: 4, checks: 20 });
  expect(day!.cells[5]).toMatchObject({ expected: 4, checks: 0 });
  expect(day!.cells[6]).toBeNull();
});
