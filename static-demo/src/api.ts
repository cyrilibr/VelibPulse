import { useEffect, useState } from 'react';
import { getStatic } from './static';

/** The hosted demo has no server. It reads exported answers of the synthetic city (static.ts). */
export const STATIC_DEMO = import.meta.env.VITE_STATIC_DEMO === '1';
/** The same files serve two separate sites. A page never talks to the other one: switching is a full page load. */
export const DEMO = STATIC_DEMO || location.pathname.startsWith('/demo/');
export const BASE = DEMO ? '/demo' : '';

export type Problem = 'bikes' | 'docks';
export type Period = 'commute' | 'commute_am' | 'commute_pm' | 'all' | 'working_day' | 'weekend' | 'public_holiday';

export interface Slot {
  slot: string;
  status: 'captured' | 'frozen' | 'stale' | 'failed' | 'missed' | 'pending';
  collector: 'local' | 'cloud' | null;
  cloud: SlotResult | null;
  laptop: SlotResult | null;
  attempts: number;
  reason: string | null;
  delay_s: number | null;
  latency_ms: number | null;
  rows_total: number | null;
  rows_rejected: number | null;
  partial: boolean;
  sha: string | null;
}
export type SlotResult = 'captured' | 'frozen' | 'stale' | 'failed' | 'missed' | 'pending' | 'awaiting_sync';

export interface State {
  now: string;
  origin: 'live' | 'drill' | 'synthetic' | null;
  last_cloud_capture: string | null;
  last_local_capture: string | null;
  last_cloud_import: string | null;
  last_publication: string | null;
  published_up_to: string | null;
  publication_id: number | null;
  last_build: 'published' | 'failed' | 'rolled_back' | null;
  incidents: { code: string; detail: string; opened_at: string }[];
  first_slot: string | null;
  expected: number;
  captured: number;
  lost: number;
  stale: number;
  awaiting: number;
  delay_p50_s: number | null;
  delay_p95_s: number | null;
}
export interface Collector {
  collector: 'local' | 'cloud';
  active_from: string;
  known: number;
  captured: number;
  lost: number;
  stale: number;
  awaiting: number;
  delay_p95_s: number | null;
}
export interface StateReply { state: State; slots: Slot[]; collectors: Collector[]; sync?: { at: string; source_found: boolean; last_success_at: string | null } | null }

export interface Side { hits: number; checks: number; rate: number | null; hit_days: number; days: number; coverage: number | null; ranked: boolean }
export interface Station { id: string; code: string | null; name: string; lat: number; lon: number; expected: number; bikes: Side; docks: Side }
export interface Network {
  expected_slots: number;
  captured_slots?: number;
  /** Captured, but old or a repetition: no station could be judged. */
  unusable_slots?: number;
  expected_station_slots: number;
  /** Observed stations that the feed's station list does not name. They count in every total and cannot be listed. */
  unmapped_stations?: number;
  pickup_eligible: number;
  pickup_empty: number;
  return_eligible: number;
  return_full: number;
  fresh_station_coverage: number | null;
}
export interface StationsReply { network: Network | null; stations: Station[]; periods: { period: Period; expected_slots: number }[] }

/** One published slot: how it was captured, and the network at that moment. */
export interface ReplaySlot extends Slot { loaded_at: string | null; /** End of the first good build that began after this capture was loaded. */ first_published: string | null; stations: number; bikes_hits: number; bikes_checks: number; docks_hits: number; docks_checks: number; mechanical: number | null; ebike: number | null; typed: number }
export interface ReplayReply { origin: string; publication_id: number; slots: ReplaySlot[] }
export interface StationRow { id: string; bikes: number | null; docks: number | null; mechanical: number | null; ebike: number | null; state: Reading['state']; accepts_returns: Reading['accepts_returns'] }
export type FrameRow = [id: string, bikes: number, docks: number, mechanical: number | null, ebike: number | null, state: Reading['state'], accepts_returns: Reading['accepts_returns']];
export interface FrameReply { origin: string; publication_id: number; slot: string; stations: FrameRow[] }

export interface Hour { day: string; hour: number; expected: number; fresh: number; bikes_hits: number; bikes_checks: number; docks_hits: number; docks_checks: number }
export interface Reading {
  slot: string;
  observed_at: string | null;
  last_reported: string | null;
  bikes: number | null;
  mechanical: number | null;
  ebike: number | null;
  docks: number | null;
  capacity: number | null;
  /** One reason only: a station that neither rents nor returns reads "not_renting". */
  state: 'valid' | 'missing' | 'stale' | 'closed' | 'not_renting' | 'not_returning';
  /** Null: unknown. The data was too old, or the publication is from before this was recorded. */
  accepts_returns: boolean | null;
  sha: string | null;
}
export interface Trial {
  verdict: 'PASS' | 'FAIL' | 'INCONCLUSIVE' | 'PENDING';
  number?: number;
  /** What can still arrive. Empty once the report is final. */
  waiting_for?: string[];
  measured_at: string;
  start: string;
  end: string;
  slots: { total: number; captured: number; lost: number; still_open: number };
  /** `unknown` says which evidence is missing. A check with a gap in its evidence is never met. */
  checks: Record<string, { limit: number; measured: number | null; within?: boolean; met: boolean; unknown?: string | null }>;
}
/** A report file that is there and cannot be read: not the same as no report. */
export interface Unreadable { error: string }
export interface CollectionReply {
  slots: Slot[];
  incidents: { code: string; opened_at: string; resolved_at: string | null; detail: string }[];
  publications: { status: string; finished_at: string; seconds: number; as_of_slot: string | null; detail: string | null }[];
  trial: Trial | Unreadable | null;
  drill?: Drill | Unreadable | null;
}
export interface Drill { kind: string; run_at: string; steps: { t_s: number; step: string; result: unknown }[] }

export interface Loaded<T> { data?: T; error?: string; loading: boolean }

/** One request. Rejects with a short code. An answer of the wrong origin is refused, whatever it contains. */
export async function get<T>(url: string, signal?: AbortSignal): Promise<T> {
  if (STATIC_DEMO) return getStatic<T>(url, signal);
  const r = await fetch(BASE + url, { signal }).catch((e: unknown) => { throw signal?.aborted ? e : new Error('server_unreachable'); });
  // A body can break off under a 200: the server died, or the request was cancelled halfway. That is not an answer.
  const body = await r.json().catch((e: unknown) => { throw signal?.aborted ? e : new Error('server_unreachable'); });
  if (!r.ok) throw new Error(body.error);
  if (body.origin !== (DEMO ? 'synthetic' : 'live')) throw new Error(DEMO ? 'not_a_demo' : 'not_live');
  return body;
}

/** Fetch JSON and fetch it again when `version` changes. The last good answer stays visible while a newer one loads,
 *  but only for the same address: one station's history must never appear under another's name. */
export function useApi<T>(url: string | null, version: unknown = 0): Loaded<T> {
  const [result, setResult] = useState<Loaded<T> & { url?: string }>({ loading: true });
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!url) return;
    const stop = new AbortController();
    let retry = 0;
    get<T>(url, stop.signal)
      .then((data) => setResult({ url, data, loading: false }))
      .catch((e: Error) => {
        if (stop.signal.aborted) return;
        setResult((old) => ({ ...keep(old, url), error: e.message, loading: false }));
        if (e.message.endsWith('_unreachable')) retry = window.setTimeout(() => setAgain((n) => n + 1), 5000);
      });
    return () => { stop.abort(); clearTimeout(retry); };
  }, [url, version, again]);
  return result.url === url ? result : { loading: true };
}

const keep = <T,>(old: Loaded<T> & { url?: string }, url: string) => ({ url, data: old.url === url ? old.data : undefined });
