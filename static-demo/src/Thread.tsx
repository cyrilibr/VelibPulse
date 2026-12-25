import { useEffect, useMemo, useRef, useState } from 'react';
import { DEMO, type Problem, type ReplaySlot } from './api';
import { elapsed } from './compare';
import { ago, clock, dateOf, day, n } from './format';
import { explain, isCheck, isHit, moment, type Moment } from './moment';
import type { Replay, Trend } from './replay';

const DAY = 96;

export interface Window { key: string; from: number; to: number; offset: number; columns: number }
/** Splits the slots into Paris days. A young archive gets one window instead, so its few slots stay readable. */
export function windows(slots: { slot: string }[]): Window[] {
  if (!slots.length) return [];
  if (slots.length < DAY) return [{ key: dateOf(slots[0]!.slot), from: 0, to: slots.length, offset: 0, columns: Math.max(24, slots.length) }];
  const out: Window[] = [];
  slots.forEach((s, i) => {
    const key = dateOf(s.slot), last = out.at(-1);
    if (last?.key === key) last.to = i + 1; else out.push({ key, from: i, to: i + 1, offset: 0, columns: DAY });
  });
  // The first day may start late: it ends at the right edge like any other. Clock changes make 92 or 100 slots.
  return out.map((w, i) => ({ ...w, columns: Math.max(DAY, w.to - w.from), offset: i === 0 ? Math.max(0, DAY - (w.to - w.from)) : 0 }));
}

/** Bikes above the line and docks below it are two questions. A station can rent and take nothing back, so each half is judged by itself. */
interface Half { size: number; tone: 'city' | 'ok' | 'mute' | 'old'; zero: boolean }
interface Bar { up: Half; down: Half; gap: boolean }
/** An answer came, but nothing in it could be judged. That is neither a value nor a gap. */
const UNJUDGED: Half = { size: 0.3, tone: 'old', zero: false };
const OLD: Bar = { up: UNJUDGED, down: UNJUDGED, gap: false }, NO: Bar = { ...OLD, gap: true };
/** The share of stations without one. null: no station could be judged, which is not 0%. */
const share = (s: ReplaySlot, of: Problem) => (s[`${of}_checks`] ? s[`${of}_hits`] / s[`${of}_checks`] : null);

/** Above the line is about bikes, below it about docks. For the city: stations without one. For a station: its count. */
export function bars(slots: ReplaySlot[], w: Window, trend: Trend | undefined, station: boolean, top: number): Bar[] {
  return slots.slice(w.from, w.to).map((s, i): Bar => {
    const none = s.status === 'stale' || s.status === 'frozen' ? OLD : NO;
    if (!station) {
      const [up, down] = [share(s, 'bikes'), share(s, 'docks')], half = (x: number | null): Half => (x === null ? UNJUDGED : { size: x / top, tone: 'city', zero: false });
      return up === null && down === null ? none : { up: half(up), down: half(down), gap: false };
    }
    const r = trend?.[w.from + i], rent = moment(r, 'bikes'), take = moment(r, 'docks');
    if (rent.kind === 'missing') return none;
    if (rent.kind === 'stale') return OLD;
    const { bikes, docks } = rent, size = Math.max(1, r!.capacity ?? 0, bikes! + docks!), half = (count: number, m: Moment, of: Problem): Half => ({ size: count / size, tone: isCheck(m) ? 'ok' : 'mute', zero: isHit(m, of) });
    return { up: half(bikes!, rent, 'bikes'), down: half(docks!, take, 'docks'), gap: false };
  });
}
export const BASE = 50; // the line, on a height of 100: one scale for both directions
/** One path per colour: 672 slots are five elements, and nothing has to be laid out while time runs. */
export function draw(view: Bar[], offset = 0) {
  const p = { up: '', down: '', off: '', old: '', zero: '', base: '' };
  const slim = view.length > 200 ? 0 : 0.14;
  view.forEach((b, i) => {
    if (b.gap) return;
    const x = (i + offset + slim / 2).toFixed(2), wide = (1 - slim).toFixed(2), box = (y: number, h: number) => (h ? `M${x} ${y.toFixed(2)}h${wide}v${h.toFixed(2)}h-${wide}z` : '');
    for (const side of ['up', 'down'] as const) {
      const { size, tone, zero } = b[side], up = side === 'up';
      p[tone === 'mute' ? 'off' : tone === 'old' ? 'old' : side] += up ? box(BASE - 1 - size * (BASE - 1), size * (BASE - 1)) : box(BASE + 1, size * (99 - BASE));
      if (zero) p.zero += box(up ? BASE - 6 : BASE + 1, 5); // a thin strip: a tall one would look like a value
    }
    p.base += `M${i + offset} ${BASE - 1}h1v2h-1z`;
  });
  return p;
}
const holes = (view: Bar[]) => view.reduce<[number, number][]>((out, b, i) => { if (b.gap) { const g = out.at(-1); if (g && g[1] === i) g[1] = i + 1; else out.push([i, i + 1]); } return out; }, []);

export function useWide(query = '(min-width: 900px)') {
  const [on, set] = useState(() => matchMedia(query).matches);
  useEffect(() => { const m = matchMedia(query), f = () => set(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, [query]);
  return on;
}

interface Props {
  replay: Replay; problem: Problem; station?: { name: string; trend?: Trend } | null; compact?: boolean; now?: string;
  /** The second hand, when two moments are compared. */
  then?: { index: number; go: (i: number) => void } | null;
}

export function Thread({ replay, problem, station, compact, now, then }: Props) {
  const { slots, index, slot, playing, speed, latest, go, play, setSpeed } = replay;
  const wide = useWide();
  const days = useMemo(() => windows(slots), [slots]);
  const today = days.find((x) => index >= x.from && index < x.to) ?? days.at(-1);
  const week = wide && slots.length >= DAY;
  const w = useMemo<Window | undefined>(() => (week ? { key: 'week', from: 0, to: slots.length, offset: 0, columns: slots.length } : today), [week, slots, today?.key]);
  const top = useMemo(() => Math.max(0.02, ...slots.flatMap((s) => [share(s, 'bikes') ?? 0, share(s, 'docks') ?? 0])), [slots]);
  const tick = [0.5, 0.25, 0.1, 0.05, 0.02].find((x) => x <= top)!; // the scale, on both sides
  const view = useMemo(() => (w ? bars(slots, w, station?.trend, !!station, top) : []), [slots, w, station?.trend, !!station, top]);
  const path = useMemo(() => draw(view, w?.offset), [view, w]), gaps = useMemo(() => holes(view), [view]);
  const noons = useMemo(() => slots.flatMap((s, i) => (clock(s.slot) === '12:00' ? [i] : [])), [slots]);
  const [near, setNear] = useState<number | null>(null);
  useEffect(() => { if (near === null) return; const f = (e: KeyboardEvent) => { if (e.key === 'Escape') setNear(null); }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, [near === null]);
  const line = useRef<HTMLDivElement>(null), held = useRef<'now' | 'then' | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => { const on = strip.current?.querySelector<HTMLElement>('[aria-pressed=true]'); if (on) strip.current!.scrollLeft = on.offsetLeft - 40; }, [today?.key]);
  if (!w || !slot || !today) return null;

  const says = (i: number) => {
    const s = slots[i]!;
    if (station) return explain(moment(station.trend?.[i], problem), s, problem).title;
    return s.status === 'captured' ? (s[`${problem}_checks`] ? `${n(s[`${problem}_hits`])} of ${n(s[`${problem}_checks`])} stations with ${problem === 'bikes' ? 'no bike' : 'no free dock'}` : s.stations ? 'No station could be judged' : 'Not published yet')
      : s.status === 'frozen' ? 'The feed repeated itself' : s.status === 'stale' ? 'Only old data came' : 'No capture';
  };
  const when = (i: number) => `${day(slots[i]!.slot)}, ${clock(slots[i]!.slot)}`;
  const X = (i: number) => ((i - w.from + w.offset) / w.columns) * 100;
  const seen = (i: number) => i >= w.from && i < w.to;
  const toggle = () => { if (!playing && index >= today.to - 1) go(today.from); play(!playing); };
  const step = (by: number) => { play(false); go(index + by); };
  const sameTime = (to: Window) => { play(false); go(Math.min(to.to - 1, Math.max(to.from, to.from - to.offset + index - today.from + today.offset))); };
  const under = (e: React.PointerEvent) => { const r = line.current!.getBoundingClientRect(); return Math.max(w.from, Math.min(w.to - 1, w.from - w.offset + Math.floor(((e.clientX - r.left) / r.width) * w.columns))); };
  const set = (i: number) => { if (held.current === 'then') then?.go(i); else { play(false); go(i); } };
  const keys = (at: number, move: (i: number) => void) => (e: React.KeyboardEvent) => {
    const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: DAY, PageDown: -DAY }[e.key];
    if (by) { e.preventDefault(); play(false); move(Math.max(0, Math.min(slots.length - 1, at + by * (e.shiftKey && Math.abs(by) === 1 ? 4 : 1)))); }
  };
  const hand = (i: number, name: string, move: (i: number) => void) => (
    <input type="range" aria-label={name} min={w.from} max={w.to - 1} value={i} aria-valuetext={`${when(i)}. ${says(i)}`} onChange={(e) => { play(false); move(Number(e.target.value)); }} onKeyDown={keys(i, move)} />
  );
  const inside = (i: number) => Math.max(0, Math.min(100, X(i + 0.5))); // the other moment can lie on a day that is not shown
  const first = then ? inside(Math.min(index, then.index)) : 0, last = then ? inside(Math.max(index, then.index)) : 0;
  const hours = week ? [] : Array.from({ length: w.to - w.from }, (_, i) => w.from + i).filter((i) => clock(slots[i]!.slot).endsWith(':00') && (w.columns < DAY || Number(clock(slots[i]!.slot).slice(0, 2)) % 6 === 0));

  return (
    <section data-problem={problem} className={`thread${compact ? ' compact' : ''}${station ? ' of-station' : ''}${then ? ' pinned' : ''}`} aria-label="Time">
      <div className="now" aria-live={playing ? 'off' : 'polite'} aria-atomic="true">
        <span className="now-time">{clock(slot.slot)}</span>
        <span className="now-day">{day(slot.slot)}{index === latest && <em>, latest{now && !DEMO && `, ${ago(slot.slot, now)}`}</em>}</span>
        <span className="now-says">{says(index)}</span>
      </div>
      <div className="keys">
        <i className={`awake${playing ? '' : ' rest'}`} aria-hidden="true" />
        <button type="button" onClick={() => step(-1)} disabled={index <= 0} aria-label="Previous slot"><Icon d="M15 5 8 12l7 7" /></button>
        <button type="button" className="play" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>{playing ? <Icon d="M8 5v14M16 5v14" /> : <Icon d="M8 5l11 7-11 7z" fill />}</button>
        <button type="button" onClick={() => step(1)} disabled={index >= slots.length - 1} aria-label="Next slot"><Icon d="m9 5 7 7-7 7" /></button>
        <button type="button" className="speed" title="Hours of the record per second" onClick={() => setSpeed(speed === 4 ? 8 : speed === 8 ? 2 : 4)} aria-label={`${speed / 4} h/s, hours of the record per second. Change speed`}>{speed / 4} h/s</button>
        <button type="button" className="to-latest" onClick={() => { play(false); go(latest); }} disabled={index === latest}>Latest</button>
      </div>
      <div className="time">
        <div className={`line${w.to - w.from + w.offset < w.columns / 2 ? ' begun' : ''}`} ref={line} onPointerMove={(e) => { const i = under(e); setNear(i); if (held.current) set(i); }} onPointerLeave={() => { if (!held.current) setNear(null); }}
          onPointerDown={(e) => {
            const i = under(e), r = line.current!.getBoundingClientRect(), px = (k: number) => Math.abs(r.left + (X(k + 0.5) / 100) * r.width - e.clientX);
            held.current = then && px(then.index) < 16 && px(then.index) < px(index) ? 'then' : 'now';
            line.current!.setPointerCapture(e.pointerId); set(i); setNear(i);
          }}
          onPointerUp={(e) => { held.current = null; if (e.pointerType !== 'mouse') setNear(null); }} onPointerCancel={() => { held.current = null; setNear(null); }}>
          <svg viewBox={`0 0 ${w.columns} 100`} preserveAspectRatio="none" aria-hidden="true">{week && <path className="day-line" d={days.slice(1).map((d) => `M${d.from} 0V100`).join('')} />}<path className="up" d={path.up} /><path className="down" d={path.down} /><path className="off" d={path.off} /><path className="old" d={path.old} /><path className="zero" d={path.zero} /><path className="base" d={path.base} /></svg>
          {gaps.map(([a, b]) => <span key={a} className={`gap${(b - a) / w.columns < 0.004 ? ' short' : ''}`} style={{ left: `${X(w.from + a)}%`, width: `${((b - a) / w.columns) * 100}%` }}>{b - a > (week ? 40 : 8) && <b>Not captured</b>}</span>)}
          <span className="side above" aria-hidden="true">{station ? 'Bikes' : 'No bike'}</span><span className="side below" aria-hidden="true">{station ? 'Free docks' : 'No free dock'}</span>
          {!station && [1, -1].map((k) => <span key={k} className="scale" style={{ top: `${BASE - (k * (BASE - 1) * tick) / top}%` }} aria-hidden="true">{100 * tick}%</span>)}
          {then && <span className={`between${last - first < (week ? 10 : 27) ? (last > 80 ? ' tight before' : ' tight') : ''}`} style={{ left: `${first}%`, width: `${last - first}%` }}><b>{elapsed(slots[then.index]!.slot, slot.slot)}</b></span>}
          {then && seen(then.index) && <span className="cursor then" style={{ left: `${X(then.index + 0.5)}%` }} />}
          <span className="cursor" style={{ left: `${X(index + 0.5)}%` }} />
          {hand(index, station ? `Time, for ${station.name}` : 'Time, for the whole city', go)}
          {then && hand(then.index, 'Earlier moment', then.go)}
          {near !== null && <Loupe slots={slots} i={near} at={X(near + 0.5)} trend={station?.trend} station={!!station} top={top} title={when(near)} says={says(near)} />}
        </div>
        <div className="ticks">{week
          ? days.map((d) => <button key={d.key} type="button" aria-pressed={d === today} hidden={d.to - d.from < 40} style={{ left: `${X(d.from)}%` }} onClick={() => sameTime(d)}>{day(slots[d.to - 1]!.slot).replace(/ [A-Z][a-z]+$/, '')}</button>).concat(noons.filter((i) => today && i >= today.from && i < today.to).map((i) => <i key={`n${i}`} className="noon" style={{ left: `${X(i)}%` }}>noon</i>))
          : hours.map((i) => <i key={i} style={{ left: `${X(i)}%` }}>{clock(slots[i]!.slot)}</i>)}</div>
        {!week && days.length > 1 && !compact && <div ref={strip} className="days" role="group" aria-label="Day">{days.map((d) => <button key={d.key} type="button" aria-pressed={d === today} onClick={() => sameTime(d)}>{day(slots[d.to - 1]!.slot).replace(/ [A-Z][a-z]+$/, '')}</button>)}</div>}
      </div>
    </section>
  );
}

const SPAN = 12; // slots on each side: three hours
/** The slots around the pointer, large enough to aim at a single quarter of an hour. */
function Loupe({ slots, i, at, trend, station, top, title, says }: { slots: ReplaySlot[]; i: number; at: number; trend?: Trend; station: boolean; top: number; title: string; says: string }) {
  const from = Math.max(0, Math.min(slots.length - 2 * SPAN - 1, i - SPAN)), to = Math.min(slots.length, from + 2 * SPAN + 1);
  const view = bars(slots, { key: '', from, to, offset: 0, columns: to - from }, trend, station, top), p = draw(view);
  return (
    <span className="loupe" style={{ left: `clamp(6.5rem, ${at}%, 100% - 6.5rem)` }} aria-hidden="true">
      <b>{title}</b>{says}
      <svg viewBox={`0 0 ${to - from} 100`} preserveAspectRatio="none"><rect className="pick" x={i - from} width="1" height="100" />{holes(view).map(([a, b]) => <rect key={a} className="void" x={a} width={b - a} height="100" />)}<path className="up" d={p.up} /><path className="down" d={p.down} /><path className="off" d={p.off} /><path className="old" d={p.old} /><path className="zero" d={p.zero} /><path className="base" d={p.base} /></svg>
    </span>
  );
}

export const Icon = ({ d, fill }: { d: string; fill?: boolean }) => <svg className="icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d={d} fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;
