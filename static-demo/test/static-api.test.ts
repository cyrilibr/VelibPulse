// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FrameReply, Reading, ReplayReply, StationsReply } from '../src/api';

type Files = Record<string, unknown>;
let asked: string[] = [];
/** A page that gets `files` from its own site, as GitHub Pages would answer. */
async function page(files: (name: string) => string | undefined) {
  asked = [];
  vi.resetModules();
  vi.stubEnv('VITE_STATIC_DEMO', '1');
  vi.stubGlobal('location', { pathname: '/VelibPulse/', href: 'https://example.org/VelibPulse/' });
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url);
    const text = files(url.split('static-api/')[1] ?? '');
    return text === undefined ? new Response('<h1>404</h1>', { status: 404 }) : new Response(text);
  });
  return import('../src/api');
}
const from = (files: Files) => (name: string) => (name in files ? JSON.stringify(files[name]) : undefined);
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('the adapter, with two stations and two slots made by hand', () => {
  const A = '2026-11-02T23:45:00+00:00', B = '2026-11-03T00:00:00+00:00', shared = { origin: 'synthetic', publication_id: 4 };
  const files: Files = {
    'state.json': { ...shared, state: { publication_id: 4 } },
    'stations-all.json': { ...shared, stations: [{ id: '900017' }] },
    'frames/2026-11-02.json': { ...shared, frames: { [A]: [['900017', 0, 9, 0, 0, 'valid', true]] } },
    'frames/2026-11-03.json': { ...shared, frames: {} },
    // 900017 % 16 = 1
    'station-buckets/01.json': { ...shared, slots: [A, B], shas: [null, 'abc'], stations: { 900017: [[A, A, 0, 0, 0, 9, 9, 'valid', true, 1], [null, null, null, null, null, null, null, 'missing', null, 0]] } },
  };

  it('answers every kind of request, and an observed zero stays different from a gap', async () => {
    const { DEMO, get } = await page(from(files));
    expect(DEMO).toBe(true);
    expect(await get('/api/state')).toEqual(files['state.json']);
    expect(await get('/api/stations?period=all')).toEqual(files['stations-all.json']);
    // The same moment, written in another time zone, belongs to another date there.
    expect(await get<FrameReply>(`/api/frame/${encodeURIComponent('2026-11-03T00:45:00+01:00')}`)).toMatchObject({ publication_id: 4, stations: [['900017', 0, 9, 0, 0, 'valid', true]] });
    expect((await get<FrameReply>(`/api/frame/${B}`)).stations).toEqual([]);
    const { trend } = await get<{ trend: Reading[] }>('/api/station/900017');
    expect(trend).toEqual([
      { slot: A, observed_at: A, last_reported: A, bikes: 0, mechanical: 0, ebike: 0, docks: 9, capacity: 9, state: 'valid', accepts_returns: true, sha: 'abc' },
      { slot: B, observed_at: null, last_reported: null, bikes: null, mechanical: null, ebike: null, docks: null, capacity: null, state: 'missing', accepts_returns: null, sha: null },
    ]);
  });

  it('refuses unknown addresses without a request, and unknown stations', async () => {
    const { get } = await page(from(files));
    for (const url of ['/api/nothing', '/api/stations?period=../state', '/api/station/-1', '/api/station/1.5', '/api/frame/yesterday']) await expect(get(url)).rejects.toThrow('not_found');
    expect(asked).toEqual([]);
    await expect(get('/api/station/900033')).rejects.toThrow('not_found'); // same file, but not in it
  });

  it('refuses data that is not synthetic, and a page that is not data', async () => {
    const { get } = await page(from({ 'state.json': { ...shared, origin: 'live' }, 'hours.json': { hours: [] } }));
    await expect(get('/api/state')).rejects.toThrow('not_a_demo');
    await expect(get('/api/hours')).rejects.toThrow('not_a_demo');
    const broken = await page((name) => (name === 'state.json' ? '{"origin": "synth' : undefined));
    await expect(broken.get('/api/state')).rejects.toThrow('server_unreachable');
  });

  it('asks again after a failure, keeps a good file, and lets one asker leave without harming another', async () => {
    let up = false;
    const { get } = await page((name) => (up ? from(files)(name) : undefined));
    await expect(get('/api/state')).rejects.toThrow('not_found');
    up = true;
    const stop = new AbortController();
    const left = get('/api/state', stop.signal), stays = get('/api/state');
    stop.abort();
    await expect(left).rejects.toThrow(/abort/i);
    expect(await stays).toEqual(files['state.json']);
    await get('/api/state');
    expect(asked).toHaveLength(2);
  });
});

const DATA = path.resolve(__dirname, '../public/static-api');
describe.runIf(existsSync(DATA))('the exported files in public/static-api', () => {
  let get: <T>(url: string) => Promise<T>, replay: ReplayReply, everyone: StationsReply;
  beforeEach(async () => {
    ({ get } = await page((name) => { const f = path.join(DATA, name); return existsSync(f) ? readFileSync(f, 'utf8') : undefined; }));
    replay = await get('/api/replay'); everyone = await get('/api/stations?period=all');
  });

  it('are the complete synthetic city', () => {
    expect([replay.origin, replay.slots.length, everyone.stations.length]).toEqual(['synthetic', 672, 420]);
    expect(everyone.stations.every((s) => s.name.startsWith('Synthetic '))).toBe(true);
  });

  it('say the same in the timeline, in each slot, in the hours and in the totals', async () => {
    const sum = <T,>(rows: T[], f: (r: T) => number) => rows.reduce((a, r) => a + f(r), 0);
    for (const s of replay.slots) {
      const { stations: rows, publication_id } = await get<FrameReply>(`/api/frame/${s.slot}`);
      const rents = rows.filter((r) => r[5] === 'valid' || r[5] === 'not_returning'), returns = rows.filter((r) => r[6]);
      expect([publication_id, s.slot, rows.length, rents.length, rents.filter((r) => r[1] === 0).length, returns.length, returns.filter((r) => r[2] === 0).length])
        .toEqual([replay.publication_id, s.slot, s.stations, s.bikes_checks, s.bikes_hits, s.docks_checks, s.docks_hits]);
    }
    const { hours } = await get<{ hours: { bikes_hits: number; bikes_checks: number; docks_hits: number; docks_checks: number }[] }>('/api/hours'), n = everyone.network!;
    expect([sum(hours, (h) => h.bikes_hits), sum(hours, (h) => h.bikes_checks), sum(hours, (h) => h.docks_hits), sum(hours, (h) => h.docks_checks)]).toEqual([n.pickup_empty, n.pickup_eligible, n.return_full, n.return_eligible]);
  });

  it('give each station the values that its slots have', async () => {
    const frames = new Map<string, FrameReply['stations'][number]>();
    for (const s of replay.slots) for (const r of (await get<FrameReply>(`/api/frame/${s.slot}`)).stations) frames.set(`${s.slot} ${r[0]}`, r);
    let wrong = 0;
    for (const { id } of everyone.stations) for (const t of (await get<{ trend: Reading[] }>(`/api/station/${id}`)).trend) {
      const r = frames.get(`${t.slot} ${id}`);
      if (JSON.stringify(r?.slice(1) ?? [null, null, null, null, 'missing', null]) !== JSON.stringify([t.bikes, t.docks, t.mechanical, t.ebike, t.state, t.accepts_returns])) wrong++;
    }
    expect(wrong).toBe(0);
    expect(readdirSync(path.join(DATA, 'station-buckets'))).toHaveLength(16);
  });
});
