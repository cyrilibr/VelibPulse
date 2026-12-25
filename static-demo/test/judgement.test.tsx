import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TrialReport } from '../classic/Collection';
import type { Reading, ReplaySlot, Station, Trial } from '../src/api';
import { get } from '../src/api';
import { byHour, byRate, hardest, isDayOff, likeDay, suggest } from '../src/compare';
import { Credits } from '../src/Cover';
import { journey } from '../src/journey';
import { hasRows, type Replay } from '../src/replay';
import { Evidence, Hours } from '../src/StationPanel';
import { bars, draw } from '../src/Thread';

// Every expected value here is worked out by hand from docs/metrics.md, not taken from the code.
const slot = (t: string, over: Partial<ReplaySlot> = {}): ReplaySlot => ({ slot: t, status: 'captured', collector: 'local', cloud: null, laptop: 'captured', attempts: 1, reason: null, delay_s: 3, latency_ms: 90, rows_total: 10, rows_rejected: 0, partial: false, sha: 'abc', loaded_at: t, first_published: t, stations: 10, bikes_hits: 0, bikes_checks: 10, docks_hits: 0, docks_checks: 10, mechanical: 5, ebike: 5, typed: 10, ...over });
const read = (t: string, bikes: number, docks: number, state: Reading['state'] = 'valid', accepts_returns: boolean | null = state === 'valid'): Reading => ({ slot: t, observed_at: t, last_reported: t, bikes, mechanical: bikes, ebike: 0, docks, capacity: 10, state, accepts_returns, sha: 'abc' });
const day = (count: number) => ({ key: '', from: 0, to: count, offset: 0, columns: count });
const T = '2026-11-02T07:00:00Z';
afterEach(() => vi.unstubAllGlobals());

describe('the timeline judges bikes and free docks each by its own rule', () => {
  const one = (r: Reading) => bars([slot(T)], day(1), [r], true, 1)[0]!;
  it('shows the full station that only takes bikes back', () => {
    const b = one(read(T, 10, 0, 'not_renting', true));
    expect([b.up.tone, b.up.zero, b.down.tone, b.down.zero]).toEqual(['mute', false, 'ok', true]);
  });
  it('does not accuse a station of lacking docks that it does not offer', () => {
    const b = one(read(T, 5, 0, 'not_returning', false));
    expect([b.up.tone, b.up.zero, b.down.tone, b.down.zero]).toEqual(['ok', false, 'mute', false]);
  });
  it('still marks the last bike gone from a station that takes none back', () => {
    const b = one(read(T, 0, 6, 'not_returning', false));
    expect([b.up.tone, b.up.zero, b.down.tone, b.down.zero]).toEqual(['ok', true, 'mute', false]);
  });
  it('draws an unrecorded return flag as unjudged, never as a zero', () => {
    const b = one(read(T, 5, 0, 'not_renting', null));
    expect([b.down.tone, b.down.zero]).toEqual(['mute', false]);
  });
  it('marks both when nothing can be rented and nothing returned', () => {
    const p = draw(bars([slot(T)], day(1), [read(T, 0, 0)], true, 1));
    expect(p.zero.match(/M/g)).toHaveLength(2);
  });
  it('mutes both halves of a closed station', () => {
    const p = draw(bars([slot(T)], day(1), [read(T, 4, 4, 'closed', false)], true, 1));
    expect([p.off.match(/M/g)?.length, p.up + p.down + p.zero]).toEqual([2, '']);
  });
  it('keeps a city slot that can be judged on one side only, and does not call the other side 0%', () => {
    const view = bars([slot(T, { bikes_checks: 0, docks_checks: 10, docks_hits: 5 }), slot(T, { bikes_hits: 2, docks_checks: 0 }), slot(T, { bikes_hits: 0, docks_hits: 0 })], day(3), undefined, false, 1);
    expect(view.map((b) => b.gap)).toEqual([false, false, false]);
    expect(view.map((b) => [b.up.tone, b.up.size, b.down.tone, b.down.size])).toEqual([['old', 0.3, 'city', 0.5], ['city', 0.2, 'old', 0.3], ['city', 0, 'city', 0]]);
  });
});

describe('the hardest hour', () => {
  const none = () => Array.from({ length: 24 }, () => ({ hits: 0, checks: 0 }));
  const show = (hours: [bikes: number, count: number, from: string][]) => {
    const slots = hours.flatMap(([, count, from]) => Array.from({ length: count }, (_, i) => slot(new Date(Date.parse(from) + 7 * 86_400_000 * Math.floor(i / 4) + (i % 4) * 900_000).toISOString())));
    const trend = hours.flatMap(([bikes, count]) => Array.from({ length: count }, () => bikes)).map((bikes, i) => read(slots[i]!.slot, bikes, 5));
    const { unmount, container } = render(<Hours trend={trend} replay={{ slots, slot: slots[0] } as unknown as Replay} problem="bikes" lack="no bike" />);
    const text = container.textContent!;
    unmount();
    return text;
  };
  it('is not named from an hour with fewer than 8 checks', () => {
    const text = show([[0, 4, '2026-11-02T23:00:00Z']]); // Tuesday 00:00 in Paris: 4 of 4 empty
    expect(text).toContain('No hour stands out yet');
    expect(text).toContain('4 of 4 checks had no bike');
    expect(text).not.toMatch(/Hardest|Never/);
  });
  it('does not turn into "never" when only a thin hour ran out', () => {
    const text = show([[3, 8, '2026-11-03T07:00:00Z'], [0, 4, '2026-11-03T16:00:00Z']]);
    expect(text).toContain('No hour stands out yet');
    expect(text).toContain('4 of 12 checks');
    expect(text).not.toMatch(/Hardest|Never/);
  });
  it('is named with evidence, and never is said only of a station that never ran out', () => {
    expect(show([[0, 8, '2026-11-03T07:00:00Z'], [3, 8, '2026-11-03T16:00:00Z']])).toContain('Hardest on weekdays, 8:00 to 9:00');
    expect(show([[3, 8, '2026-11-03T07:00:00Z']])).toContain('Never without a bike on this timeline');
  });
  it('lets a thin hour with a higher share lose', () => {
    const week = none(), end = none();
    week[8] = { hits: 4, checks: 8 }; week[17] = { hits: 7, checks: 7 }; end[3] = { hits: 5, checks: 8 };
    expect(hardest([week, end])).toMatchObject({ d: 1, h: 3, hits: 5 });
    expect(hardest([none(), none()])).toBeNull();
  });
});

it('ranks ties as docs/metrics.md does: more affected checks, then the lower station number', () => {
  const s = (id: string, hits: number, checks: number) => ({ id, bikes: { hits, checks } }) as Station;
  const all = [s('10000', 1, 4), s('2000', 1, 4), s('7', 2, 8), s('30', 1, 2), s('400', 0, 9)];
  expect([...all].sort(byRate('bikes')).map((x) => x.id)).toEqual(['30', '7', '2000', '10000', '400']);
  expect([...all].sort(byRate('bikes', true)).map((x) => x.id)).toEqual(['400', '7', '2000', '10000', '30']);
});

describe('days off', () => {
  it('compares a working day after a holiday with a working day', () => {
    const at = (d: string) => slot(`${d}T08:00:00Z`);
    const days = ['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28'].map(at); // Friday 25 December is a holiday
    expect(likeDay(days, 5)).toBe(1); // Monday with Thursday, not with the holiday
    expect(likeDay(days, 3)).toBe(2); // Saturday with the holiday
    expect(['2026-12-25', '2026-12-26', '2026-12-28'].map(isDayOff)).toEqual([true, true, false]);
  });
  it('counts a holiday with the weekends, by the Paris date', () => {
    const slots = [slot('2026-12-24T22:45:00Z'), slot('2026-12-24T23:00:00Z')]; // 23:45 on the 24th and 00:00 on the 25th in Paris
    const [week, end] = byHour(slots.map((s) => read(s.slot, 0, 5)), slots, 'bikes');
    expect([week[23], end[0]]).toEqual([{ hits: 1, checks: 1 }, { hits: 1, checks: 1 }]);
    expect(week[0]!.checks + end[23]!.checks).toBe(0);
  });
});

it('never suggests a comparison with an answer in which nothing can be compared', () => {
  const at = (h: number, over: Partial<ReplaySlot> = {}) => slot(new Date(Date.UTC(2026, 10, 3, h)).toISOString(), over);
  expect(suggest([at(0), at(1, { status: 'frozen' }), at(2)], 2)).toBe(0);
  expect(suggest([at(0), at(1, { status: 'stale' }), at(2)], 2)).toBe(0);
  expect(suggest([at(0), at(1, { stations: 0 }), at(2)], 2)).toBe(0); // not published yet
  expect(suggest([at(1, { status: 'frozen' }), at(2)], 1)).toBe(-1);
});

describe('two kinds of old data', () => {
  const refused = slot(T, { status: 'stale', collector: null, laptop: 'stale', sha: null, stations: 0, bikes_checks: 0, docks_checks: 0 }), silent = slot(T, { status: 'stale', laptop: 'stale', bikes_checks: 0, docks_checks: 0 });
  it('asks for rows only where there are some', () => expect([hasRows(refused), hasRows(silent)]).toEqual([false, true]));
  it('follows an accepted answer to the page, and a refused one only to the archive', () => {
    const state = { published_up_to: T };
    expect([journey(refused, state).postgres, journey(silent, state).postgres, journey(silent, state).published]).toEqual(['stopped', 'passed', 'passed']);
    expect(journey(slot(T, { status: 'frozen', cloud: 'frozen', laptop: null }), state).cloud).toBe('passed');
  });
  it('does not say that nothing is on record about an answer that was refused', () => {
    render(<Evidence now={{ i: 0, slot: refused, m: { kind: 'missing', bikes: null, docks: null, mechanical: null, ebike: null } }} other={null} problem="bikes" go={() => {}} />);
    expect(screen.getByRole('row', { name: 'Capture Only an old answer' })).toBeTruthy();
  });
});

describe('origin', () => {
  it('refuses data of another origin on the live address, as the synthetic address does', async () => {
    for (const origin of ['synthetic', 'drill', null, undefined]) {
      vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ origin, stations: [] })));
      await expect(get('/api/stations')).rejects.toThrow('not_live');
    }
    vi.stubGlobal('fetch', async () => new Response('{"origin":"live","stations":[]}'));
    await expect(get('/api/stations')).resolves.toMatchObject({ origin: 'live' });
  });
  it('names the operator only for data that came from the operator', () => {
    const { rerender, container } = render(<Credits ground={null} live={false} />);
    expect(container.textContent).not.toMatch(/Smovengo|ODbL\./);
    rerender(<Credits ground={null} live />);
    expect(container.textContent).toMatch(/Smovengo/);
  });
});

describe('the trial report', () => {
  const trial = (over: Partial<Trial>): Trial => ({ verdict: 'PENDING', measured_at: T, start: T, end: T, slots: { total: 192, captured: 192, lost: 0, still_open: 0 }, checks: {}, ...over });
  it('never shows missing evidence as a limit that holds', () => {
    render(<TrialReport live trial={trial({ verdict: 'INCONCLUSIVE', checks: { partial_payloads_max: { limit: 0, measured: 0, within: true, met: false, unknown: 'no capture from outside the window' }, delay_p95_seconds_max: { limit: 600, measured: 700, within: false, met: false, unknown: null } } })} />);
    expect(screen.getByText('Not proven')).toBeTruthy();
    expect(screen.getByRole('row', { name: /under 90% of the stations at most 0 0 Unknown: no capture from outside the window/ })).toBeTruthy();
    expect(screen.getByRole('row', { name: /95th percentile .* No$/ })).toBeTruthy();
  });
  it('says what is still open, which trial it is, and when the file cannot be read', () => {
    const { rerender, container } = render(<TrialReport live trial={trial({ number: 2, waiting_for: ['5 slots', 'the run time of 2026-12-27'] })} />);
    expect(container.textContent).toMatch(/number 2.*Not final\. Still open: 5 slots; the run time of 2026-12-27\./s);
    rerender(<TrialReport live trial={{ error: 'unreadable' }} />);
    expect(container.textContent).toMatch(/cannot be read, so nothing is claimed/);
    expect(container.textContent).not.toMatch(/Passed|Failed|Not started/);
  });
});

it('keeps no exception for reduced motion', () => {
  const css = readFileSync('src/app.css', 'utf8');
  expect(css).not.toContain(':not(.awake)');
  expect(css).toMatch(/\.awake \{ display: none;/);
});
