import type { FrameRow, Reading } from './api';

/** Answers the interface's requests from exported files, for a site without a server. `scripts/public_demo.py data` in the
 *  main project writes them from the real answers of the synthetic city. Anything not marked synthetic is refused. */

interface Frames { origin: string; publication_id: number; frames: Record<string, FrameRow[]> }
type Row = [observed_at: string | null, last_reported: string | null, bikes: number | null, mechanical: number | null, ebike: number | null, docks: number | null, capacity: number | null, state: Reading['state'], accepts_returns: Reading['accepts_returns'], sha: number];
interface Bucket { origin: string; slots: string[]; shas: (string | null)[]; stations: Record<string, Row[]> }

const files = new Map<string, Promise<unknown>>();

function load<T>(file: string): Promise<T> {
  let pending = files.get(file);
  if (!pending) {
    pending = fetch(`${import.meta.env.BASE_URL}static-api/${file}`)
      .catch(() => { throw new Error('server_unreachable'); })
      .then(async (r) => {
        if (!r.ok) throw new Error(r.status === 404 ? 'not_found' : 'server_unreachable');
        const body = await r.json().catch(() => { throw new Error('server_unreachable'); });
        if (body.origin !== 'synthetic') throw new Error('not_a_demo');
        return body;
      });
    files.set(file, pending);
    pending.catch(() => files.delete(file)); // so that the next request tries again
  }
  return pending as Promise<T>;
}

async function answer(url: string): Promise<unknown> {
  const plain = /^\/api\/(state|hours|replay|collection)$/.exec(url);
  if (plain) return load(`${plain[1]}.json`);
  const period = /^\/api\/stations\?period=([a-z_]+)$/.exec(url);
  if (period) return load(`stations-${period[1]}.json`);
  if (url.startsWith('/api/frame/')) {
    const slot = decodeURIComponent(url.slice(11)), time = Date.parse(slot);
    if (Number.isNaN(time)) throw new Error('not_found');
    const day = await load<Frames>(`frames/${new Date(time).toISOString().slice(0, 10)}.json`);
    const rows = Object.entries(day.frames).find(([k]) => Date.parse(k) === time)?.[1] ?? [];
    return { origin: day.origin, publication_id: day.publication_id, slot, stations: rows };
  }
  const id = /^\/api\/station\/(\d+)$/.exec(url)?.[1];
  if (!id) throw new Error('not_found');
  const pack = await load<Bucket>(`station-buckets/${String(Number(id) % 16).padStart(2, '0')}.json`);
  const rows = pack.stations[id];
  if (!rows) throw new Error('not_found');
  const trend = rows.map(([observed_at, last_reported, bikes, mechanical, ebike, docks, capacity, state, accepts_returns, sha], i): Reading =>
    ({ slot: pack.slots[i]!, observed_at, last_reported, bikes, mechanical, ebike, docks, capacity, state, accepts_returns, sha: pack.shas[sha] ?? null }));
  return { origin: pack.origin, trend };
}

export async function getStatic<T>(url: string, signal?: AbortSignal): Promise<T> {
  const out = await answer(url);
  signal?.throwIfAborted(); // the files are shared, so only the asker leaves
  return out as T;
}
