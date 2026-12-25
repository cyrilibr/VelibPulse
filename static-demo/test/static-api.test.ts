import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const STATIC_DIR = path.resolve(__dirname, '../public/static-api');

function stubStaticFetch() {
  vi.stubGlobal('fetch', async (url: string) => {
    const idx = url.indexOf('static-api/');
    if (idx < 0) return new Response('not found', { status: 404 });
    const rel = url.slice(idx + 'static-api/'.length);
    try {
      const text = readFileSync(path.join(STATIC_DIR, rel), 'utf-8');
      return new Response(text, { status: 200, headers: { 'Content-Type': 'application/json' } });
    } catch {
      return new Response('not found', { status: 404 });
    }
  });
}

describe('static demo adapter against exported synthetic fixtures', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('serves all 7 API routes from static-api with origin=synthetic', async () => {
    vi.stubEnv('VITE_STATIC_DEMO', '1');
    stubStaticFetch();
    const { DEMO, STATIC_DEMO, get } = await import('../src/api');
    expect(STATIC_DEMO).toBe(true);
    expect(DEMO).toBe(true);

    const state = await get<{ origin: string; state: { origin: string; publication_id: number } }>('/api/state');
    expect(state.origin).toBe('synthetic');
    expect(state.state.origin).toBe('synthetic');

    const stations = await get<{ origin: string; stations: { id: string; name: string }[] }>('/api/stations?period=all');
    expect(stations.stations.length).toBe(420);
    expect(stations.stations[0]!.name).toMatch(/^Synthetic /);

    const hours = await get<{ origin: string; hours: unknown[] }>('/api/hours');
    expect(hours.hours.length).toBeGreaterThan(24);

    const replay = await get<{ origin: string; publication_id: number; slots: { slot: string }[] }>('/api/replay');
    expect(replay.slots.length).toBe(672);

    const slot = replay.slots[0]!.slot;
    const frame = await get<{ origin: string; publication_id: number; stations: unknown[] }>(`/api/frame/${encodeURIComponent(slot)}`);
    expect(frame.origin).toBe('synthetic');
    expect(frame.publication_id).toBe(replay.publication_id);
    expect(frame.stations.length).toBe(420);

    const stId = stations.stations[0]!.id;
    const hist = await get<{ origin: string; trend: { slot: string; state: string }[] }>(`/api/station/${encodeURIComponent(stId)}`);
    expect(hist.origin).toBe('synthetic');
    expect(hist.trend.length).toBe(672);
    expect(hist.trend[0]!.slot).toBe(slot);

    const col = await get<{ origin: string; slots: unknown[]; drill: { kind: string } | null }>('/api/collection');
    expect(col.origin).toBe('synthetic');
    expect(col.slots.length).toBeGreaterThan(600);
    expect(col.drill?.kind).toContain('CONTROLLED DRILL');
  });
});
