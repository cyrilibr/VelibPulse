import { afterEach, expect, it, vi } from 'vitest';
import type { Reading, ReplaySlot } from '../src/api';
import { journey, reached, wasted } from '../src/journey';
import { explain, isCheck, isHit, moment, nearest, NOTHING, tally, UNSAID } from '../src/moment';
import { align, Frames } from '../src/replay';
import { pageOf, short } from '../src/route';
import { windows } from '../src/Thread';

const row = (bikes: number | null, docks: number | null, state: Reading['state'] = 'valid', accepts_returns: boolean | null = state === 'valid') => ({ bikes, docks, mechanical: bikes, ebike: 0, state, accepts_returns });
const slot = (over: Partial<ReplaySlot> = {}): ReplaySlot => ({ slot: '2026-11-09T07:00:00+00:00', status: 'captured', collector: 'local', cloud: 'missed', laptop: 'captured', attempts: 1, reason: null, delay_s: 3, latency_ms: 90, rows_total: 420, rows_rejected: 0, partial: false, sha: 'abc123abc123', loaded_at: null, first_published: null, stations: 420, bikes_hits: 1, bikes_checks: 400, docks_hits: 0, docks_checks: 400, mechanical: 1, ebike: 1, typed: 400, ...over });

it('keeps six kinds of moment apart', () => {
  expect(moment(row(0, 9), 'bikes').kind).toBe('empty');
  expect(moment(row(9, 0), 'bikes').kind).toBe('full');
  expect(moment(row(4, 4), 'bikes').kind).toBe('available');
  expect(moment(row(0, 9, 'stale'), 'bikes').kind).toBe('stale');
  expect(moment(row(0, 9, 'closed'), 'bikes').kind).toBe('closed');
  expect(moment(undefined, 'bikes')).toBe(NOTHING);
  expect(moment(row(null, null, 'missing'), 'bikes')).toBe(NOTHING);
});
it('judges a station that takes no returns only for pickups', () => {
  expect(isHit(moment(row(0, 9, 'not_returning'), 'bikes'), 'bikes')).toBe(true);
  expect(isCheck(moment(row(9, 0, 'not_returning'), 'docks'))).toBe(false);
});
it('judges free docks by the return flag alone, and says so when it was never recorded', () => {
  expect(isHit(moment(row(0, 0, 'not_renting', true), 'docks'), 'docks')).toBe(true);
  expect(isCheck(moment(row(0, 0, 'not_renting', true), 'bikes'))).toBe(false);
  expect(moment(row(5, 5, 'not_renting', false), 'docks').kind).toBe('closed');
  expect(moment(row(5, 5, 'stale', null), 'docks').kind).toBe('stale');
  const unsaid = moment(row(5, 5, 'not_renting', null), 'docks');
  expect(unsaid).toBe(UNSAID);
  expect([unsaid.kind, isCheck(unsaid), unsaid.docks]).toEqual(['missing', false, null]);
  expect(explain(unsaid, slot(), 'docks').why).toMatch(/does not say whether it took bikes back/);
  expect(moment(row(5, 5, 'not_renting', null), 'bikes').kind).toBe('closed'); // rentals never depended on it
});
it('counts a gap against coverage and never as a zero', () => {
  const day = [row(4, 4), row(0, 8), undefined, row(0, 8, 'closed')].map((r) => moment(r, 'bikes'));
  const slots = [slot(), slot(), slot({ status: 'missed' }), slot()];
  expect(tally(day, slots, 'bikes')).toEqual({ hits: 1, checks: 2, captures: 3, slots: 4 });
  expect(explain(NOTHING, slot({ status: 'missed' }), 'bikes').counts).toMatch(/never counted as zero/i);
});
it('claims only what the database can prove about a missing capture', () => {
  const said = JSON.stringify(explain(NOTHING, slot({ status: 'missed', cloud: null }), 'bikes'));
  expect(said).toMatch(/has reached this database/);
  expect(said).not.toMatch(/nobody|never happened/i);
});
it('finds the nearest match in both directions and prefers the earlier one', () => {
  expect(nearest(9, 4, (i) => i === 2 || i === 6)).toBe(2);
  expect(nearest(9, 4, (i) => i === 8)).toBe(8);
  expect(nearest(9, 4, () => false)).toBe(-1);
});
it('joins station history by time, so a shorter or shifted answer cannot move a bar', () => {
  const slots = ['07:00', '07:15', '07:30'].map((t) => slot({ slot: `2026-11-09T${t}:00+00:00` }));
  const late = { ...row(5, 5), slot: '2026-11-09T07:30:00Z' } as Reading;
  expect(align(slots, [late]).map((r) => r?.bikes)).toEqual([undefined, undefined, 5]);
});
it('gives clock-change days their real number of slots', () => {
  const from = Date.parse('2026-10-24T22:00:00Z'); // the 25-hour day in Paris is 25 October
  const all = Array.from({ length: 300 }, (_, i) => ({ slot: new Date(from + i * 900_000).toISOString() }));
  expect(windows(all).map((w) => w.to - w.from)).toEqual([100, 96, 96, 8]);
  expect(windows(all.slice(0, 11))[0]).toMatchObject({ from: 0, to: 11, columns: 24 });
});

afterEach(() => vi.unstubAllGlobals());
const reply = (slotName: string, publication = 7) => ({ ok: true, json: async () => ({ origin: 'live', publication_id: publication, slot: slotName, stations: [['1', 1, 2, 1, 0, 'valid']] }) });
it('asks once for the same frame, drops obsolete requests, and refuses another publication', async () => {
  const asked: string[] = [];
  vi.stubGlobal('fetch', (url: string, o: { signal: AbortSignal }) => new Promise((done, fail) => {
    asked.push(url);
    o.signal.addEventListener('abort', () => fail(new DOMException('gone', 'AbortError')));
    setTimeout(() => done(reply(url, url.includes('odd') ? 8 : 7)), 5);
  }));
  const f = new Frames(7);
  const first = f.load('a'), old = f.load('b');
  old.catch(() => {});
  expect(f.load('a')).toBe(first);
  f.only(['a']);
  await expect(old).rejects.toMatchObject({ name: 'AbortError' });
  expect((await first).get('1')?.[1]).toBe(1);
  await f.load('a');
  expect(asked).toHaveLength(2);
  await expect(f.load('odd')).rejects.toThrow('new_publication');
  expect(f.peek('odd')).toBeUndefined();
});

const state = { published_up_to: '2026-11-09T07:30:00+00:00' };
it('follows a capture only as far as there is evidence', () => {
  expect(reached(journey(slot(), state))).toBe('dashboard');
  expect(journey(slot(), state).airflow).toBe('unseen');
  const fresh = journey(slot({ slot: '2026-11-09T08:00:00+00:00', stations: 0 }), state);
  expect([reached(fresh), fresh.dbt]).toEqual(['postgres', 'waiting']);
  const old = journey(slot({ status: 'stale', laptop: 'stale', sha: null, stations: 0 }), state); // the answer is archived, but goes no further
  expect([reached(old), old.postgres, old.dbt]).toEqual(['archive', 'stopped', 'idle']);
  const none = journey(slot({ status: 'missed', cloud: null, laptop: 'missed', sha: null }), state);
  expect([reached(none), none.cloud, none.archive]).toEqual(['feed', 'unseen', 'idle']);
  expect(journey(slot({ status: 'failed', laptop: 'failed', sha: null }), state).feed).toBe('stopped');
});
it('does not call a second good copy, or a file that waits for the next build, a failure', () => {
  expect(wasted(slot({ attempts: 2, cloud: 'captured' }))).toBe(0);
  expect(wasted(slot({ attempts: 3, cloud: 'captured' }))).toBe(1);
  expect(wasted(slot({ attempts: 1, cloud: null, laptop: 'missed' }))).toBe(0); // a cloud capture before its first full slot
  expect(wasted(slot({ attempts: 2, status: 'failed', laptop: 'failed', sha: null }))).toBe(2);
  expect(explain(NOTHING, slot({ stations: 0 }), 'bikes').title).toBe('Not published yet');
  expect(explain(NOTHING, slot(), 'bikes').title).toBe('Not in the capture');
});
it('reads pages and times from the address', () => {
  expect(pageOf(new URLSearchParams(''))).toBe('cover');
  expect(pageOf(new URLSearchParams('station=1'))).toBe('atlas');
  expect(pageOf(new URLSearchParams('view=nonsense'))).toBe('cover');
  expect(short('2026-11-09T18:45:00+01:00')).toBe('2026-11-09T17:45Z');
});

it('asks again for a moment whose request was just cancelled', async () => {
  let asked = 0;
  vi.stubGlobal('fetch', (_: string, { signal }: { signal: AbortSignal }) => new Promise((ok, no) => {
    asked++;
    signal.addEventListener('abort', () => no(new DOMException('cancelled', 'AbortError')));
    if (asked > 1) ok(new Response('{"origin":"live","publication_id":1,"slot":"a","stations":[["1",0,5,0,0,"valid"]]}'));
  }));
  const frames = new Frames(1);
  frames.load('a').catch(() => {});
  frames.only([]); // scrubbed away
  const rows = await frames.load('a'); // and straight back
  expect(rows.get('1')?.[1]).toBe(0);
  expect(asked).toBe(2);
  vi.unstubAllGlobals();
});
