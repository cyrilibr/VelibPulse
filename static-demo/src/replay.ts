import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type FrameReply, type FrameRow, get, type Reading, type ReplayReply, type ReplaySlot, useApi } from './api';

export type Rows = Map<string, FrameRow>;
const KEEP = 240; // frames, about 14 MB for the live network. shortcut: oldest first, not least used.

/** Loads frames one at a time per caller. Asking for a new one cancels the last, so an old answer can never win. */
export class Frames {
  private kept = new Map<string, Rows>();
  private running = new Map<string, { stop: AbortController; done: Promise<Rows> }>();
  constructor(readonly publication: number) {}

  peek = (slot: string) => this.kept.get(slot);

  load(slot: string): Promise<Rows> {
    const have = this.kept.get(slot);
    if (have) return Promise.resolve(have);
    const busy = this.running.get(slot);
    if (busy) return busy.done;
    const stop = new AbortController();
    const done = get<FrameReply>(`/api/frame/${encodeURIComponent(slot)}`, stop.signal).then((f) => {
      if (f.publication_id !== this.publication) throw new Error('new_publication');
      const rows: Rows = new Map(f.stations.map((s) => [s[0], s]));
      this.kept.set(slot, rows);
      if (this.kept.size > KEEP) this.kept.delete(this.kept.keys().next().value!);
      return rows;
    }).finally(() => { if (this.running.get(slot)?.stop === stop) this.running.delete(slot); });
    this.running.set(slot, { stop, done });
    return done;
  }

  /** Cancel every request except those still wanted. */
  only(wanted: string[]) {
    for (const [slot, r] of this.running) if (!wanted.includes(slot)) { r.done.catch(() => {}); r.stop.abort(); this.running.delete(slot); } // gone at once, or coming straight back would wait for it
  }
}

export interface Replay {
  slots: ReplaySlot[];
  /** The selected slot. The clock follows it at once. */
  index: number;
  slot?: ReplaySlot;
  /** What the map may show: rows of exactly the selected slot, an empty map for a gap, or undefined while loading. */
  rows?: Rows;
  latest: number;
  playing: boolean;
  speed: number;
  error?: string;
  go: (index: number) => void;
  play: (on: boolean) => void;
  setSpeed: (n: number) => void;
}

const EMPTY: Rows = new Map();
export const hasRows = (s: ReplaySlot | undefined) => !!s && (s.status === 'captured' || s.status === 'frozen');

/** The rows of one slot. A gap gives an empty map, never an older frame. Loads `ahead` slots early. */
function useFrame(frames: Frames, slots: ReplaySlot[], index: number, ahead: number) {
  const slot = slots[index] as ReplaySlot | undefined;
  const [shown, setShown] = useState<{ slot: string; rows?: Rows; error?: string }>();
  const [again, setAgain] = useState(0);
  const wanted = useRef(''), moved = useRef(0);
  const kept = !slot ? undefined : hasRows(slot) ? frames.peek(slot.slot) : EMPTY; // already here: shown in this very render
  useEffect(() => {
    if (!slot) return;
    wanted.current = slot.slot;
    const next = slots.slice(index + 1, index + 1 + ahead).filter(hasRows).map((s) => s.slot);
    frames.only([slot.slot, ...next]);
    if (!hasRows(slot)) return;
    if (frames.peek(slot.slot)) { for (const s of next) frames.load(s).catch(() => {}); return; }
    let retry = 0;
    // A hand that races along the timeline asks for what it stops at, not for everything it passes: the server finishes even cancelled work.
    const hurry = performance.now() - moved.current < 40 && ahead < 2;
    moved.current = performance.now();
    const start = window.setTimeout(() => { frames.load(slot.slot)
      .then((rows) => { if (wanted.current === slot.slot) setShown({ slot: slot.slot, rows }); })
      .catch((e: Error) => {
        if (wanted.current !== slot.slot || e.name === 'AbortError') return;
        setShown({ slot: slot.slot, error: e.message });
        if (e.message.endsWith('_unreachable')) retry = window.setTimeout(() => setAgain((n) => n + 1), 5000);
      });
    for (const s of next) frames.load(s).catch(() => {}); }, hurry ? 40 : 0);
    return () => { clearTimeout(start); clearTimeout(retry); };
  }, [slot, slots, index, frames, ahead, again]);
  return kept ? { slot: slot!.slot, rows: kept } : shown?.slot === slot?.slot ? shown : undefined;
}
export const indexOf = (slots: ReplaySlot[], t: string | null) => (t ? slots.findIndex((s) => Date.parse(s.slot) === Date.parse(t)) : -1);

/** The earlier observation of a comparison: its own requests, so that playing the other hand never cancels them. */
export function useThen(version: number | null, slots: ReplaySlot[], index: number) {
  const frames = useMemo(() => new Frames(version ?? -1), [version]);
  return useFrame(frames, slots, index, 0);
}

/** One selected slot for the whole interface. `asked` comes from the address, `onSettle` writes it back. `rest` is where the clock stands while
 *  nobody has asked for a time: the latest capture, unless the page says otherwise. */
export function useReplay(version: number | null, asked: string | null, onSettle?: (slot: string) => void, rest?: (slots: ReplaySlot[]) => number): Replay {
  const { data, error } = useApi<ReplayReply>(version === null ? null : '/api/replay', version);
  const slots = useMemo(() => data?.slots ?? [], [data]);
  const frames = useMemo(() => new Frames(data?.publication_id ?? -1), [data]);
  const latest = useMemo(() => slots.findLastIndex((s) => s.status === 'captured'), [slots]);
  const [picked, setPicked] = useState<string | null>(asked);
  const [playing, play] = useState(false);
  const [speed, setSpeed] = useState(4);
  const found = indexOf(slots, picked);
  const still = useMemo(() => (rest && slots.length ? rest(slots) : -1), [rest, slots]);
  const index = found >= 0 ? found : picked === null && still >= 0 ? still : latest;
  const slot = slots[index];

  useEffect(() => setPicked(asked), [asked]); // back and forward

  const current = useFrame(frames, slots, index, playing ? 4 : 1);
  const ready = !!current?.rows;
  useEffect(() => {
    if (!playing || !ready) return; // waits for a slow frame instead of skipping it
    if (index >= slots.length - 1) { play(false); return; }
    const t = setTimeout(() => { if (document.visibilityState === 'visible') setPicked(slots[index + 1]!.slot); }, 1000 / speed);
    return () => clearTimeout(t);
  }, [playing, ready, index, slots, speed]);
  useEffect(() => {
    const pause = () => document.visibilityState === 'hidden' && play(false);
    document.addEventListener('visibilitychange', pause);
    return () => document.removeEventListener('visibilitychange', pause);
  }, []);

  useEffect(() => {
    if (!picked || playing || !onSettle) return;
    const t = setTimeout(() => onSettle(picked), 250);
    return () => clearTimeout(t);
  }, [picked, playing, onSettle]);

  const go = useCallback((i: number) => {
    const s = slots[Math.max(0, Math.min(slots.length - 1, i))];
    if (s) setPicked(s.slot);
  }, [slots]);
  return { slots, index, slot, rows: current?.rows, latest, playing, speed, error: error ?? current?.error, go, play, setSpeed };
}

export type Trend = (Reading | undefined)[];
/** One station's readings, joined to the replay by slot time and never by position. */
export const align = (slots: ReplaySlot[], trend: Reading[]): Trend => {
  const by = new Map(trend.map((r) => [Date.parse(r.slot), r]));
  return slots.map((s) => by.get(Date.parse(s.slot)));
};
export function useHistory(id: string | null, version: number | null, slots: ReplaySlot[]) {
  const { data, error } = useApi<{ trend: Reading[] }>(id && slots.length ? `/api/station/${encodeURIComponent(id)}` : null, version);
  return { trend: useMemo(() => (data && slots.length ? align(slots, data.trend) : undefined), [data, slots]), error };
}
