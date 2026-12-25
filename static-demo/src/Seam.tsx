import { useCallback, useEffect, useRef, useState } from 'react';
import type { City } from './city';
import type { Problem, ReplaySlot } from './api';
import { dayName } from './compare';
import { clock, day, n } from './format';
import { room } from './theme';

interface Props { city: City | null; /** Both observations are there. */ ready: boolean; then: ReplaySlot; now: ReplaySlot; problem: Problem; station: boolean; calm: boolean }

/** One map, two observations: left of the line the earlier one, right of it the selected one. */
export function Seam({ city, ready, then, now, problem, station, calm }: Props) {
  const middle = () => { const r = room(station); return (100 * (r.left + 0.4 * (innerWidth - r.right - r.left))) / innerWidth; }; // left of the middle, clear of a selected station
  const [at, setAt] = useState(calm ? middle : 100);
  const run = useRef(0), held = useRef(false);
  const wipe = useCallback((to: number, ms = 700) => {
    cancelAnimationFrame(run.current);
    if (calm) { setAt(to); return; }
    let from = NaN, start = 0;
    const step = (t: number) => {
      setAt((x) => { if (Number.isNaN(from)) { from = x; start = t; } const k = Math.min(1, (t - start) / ms); return from + (to - from) * (1 - (1 - k) ** 3); });
      if (!start || t - start < ms) run.current = requestAnimationFrame(step);
    };
    run.current = requestAnimationFrame(step);
  }, [calm]);
  const [open, setOpen] = useState(ready);
  if (ready && !open) setOpen(true);
  useEffect(() => { if (open) wipe(middle(), 900); return () => cancelAnimationFrame(run.current); }, [open]); // the first sweep shows what the line does
  useEffect(() => { if (open) city?.split({ x: (at / 100) * city.map.getCanvas().clientWidth }); }, [city, at, open]);
  useEffect(() => () => city?.split(null), [city]);
  const move = (x: number) => { cancelAnimationFrame(run.current); setAt(Math.max(0, Math.min(100, x))); };
  const keys = (e: React.KeyboardEvent) => {
    const by = { ArrowLeft: -2, ArrowDown: -2, ArrowRight: 2, ArrowUp: 2, PageDown: -10, PageUp: 10 }[e.key];
    if (by) move(at + by); else if (e.key === 'Home') wipe(0); else if (e.key === 'End') wipe(100); else return;
    e.preventDefault();
  };
  if (!open) return null;
  const px = (at / 100) * innerWidth, edge = px < 190 ? ' at-left' : innerWidth - px < 240 ? ' at-right' : '';
  const side = (s: ReplaySlot) => { // the weekday is the difference that matters most, so it is the largest word
    const hits = s[`${problem}_hits`], checks = s[`${problem}_checks`];
    return <><small>{day(s.slot).replace(/^\w+ /, '')}</small><b>{dayName(s.slot)} {clock(s.slot)}</b><small>{checks ? <><strong>{n(hits)}</strong> of {n(checks)} with {problem === 'bikes' ? 'no bike' : 'no free dock'}</> : s.stations ? 'Nothing usable' : 'Not captured'}</small></>;
  };
  return (
    <div className={`seam${edge}`} style={{ left: `${at}%` }}>
      <button type="button" className="is-then" onClick={() => wipe(100)} title="Show this moment everywhere"><span className="sr">Then, </span>{side(then)}</button>
      <button type="button" className="is-now" onClick={() => wipe(0)} title="Show this moment everywhere"><span className="sr">Now, </span>{side(now)}</button>
      <div className="grip" role="slider" tabIndex={0} aria-label="Line between then and now" aria-orientation="horizontal" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(at)}
        aria-valuetext={`Then on the left ${Math.round(at)}% of the map, now on the rest`} onKeyDown={keys}
        onPointerDown={(e) => { held.current = true; e.currentTarget.setPointerCapture(e.pointerId); cancelAnimationFrame(run.current); }}
        onPointerMove={(e) => { if (held.current) move((100 * e.clientX) / innerWidth); }}
        onPointerUp={() => { held.current = false; }} onPointerCancel={() => { held.current = false; }}><svg viewBox="-18 -18 36 36" width="36" height="36" aria-hidden="true"><circle r="17" /><path d="M-5-5.5-10.5 0-5 5.5M5-5.5 10.5 0 5 5.5" /></svg></div>
    </div>
  );
}
