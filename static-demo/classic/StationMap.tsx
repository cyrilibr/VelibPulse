import { select } from 'd3-selection';
import { type ZoomBehavior, zoom, zoomIdentity } from 'd3-zoom';
import { memo, type PointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import type { Problem, Station } from '../src/api';
import { PROBLEMS, pct, STEPS, step } from '../src/format';
import outlines from '../src/map.json';

const COS = Math.cos((48.86 * Math.PI) / 180);
/** The same projection as scripts/build_map.py. One unit is about 111 metres. */
const xy = (s: { lon: number; lat: number }) => [(s.lon - 2.35) * COS * 1000, (48.86 - s.lat) * 1000] as const;
const VIEW = [-128, -106, 258, 230] as const;
const PLACES: [string, number, number][] = [
  ['Paris', 2.3415, 48.8635], ['Boulogne-Billancourt', 2.24, 48.8365], ['Saint-Denis', 2.357, 48.936], ['Montreuil', 2.449, 48.863],
  ['Créteil', 2.455, 48.785], ['Nanterre', 2.207, 48.893], ['Vitry-sur-Seine', 2.394, 48.79], ['Bobigny', 2.445, 48.907], ['Antony', 2.297, 48.754],
];

const Ground = memo(() => (
  <>
    <g className="communes">{outlines.communes.map((c) => <path key={c.name} d={c.d} className={c.name === 'Paris' ? 'paris' : undefined} />)}</g>
    <g className="rivers">{outlines.rivers.map((r, i) => <path key={i} d={r.d} />)}</g>
  </>
));

const Dots = memo(({ stations, problem }: { stations: Station[]; problem: Problem }) => {
  const order = stations.map((s) => [s, s[problem].checks ? step(s[problem].hits / s[problem].checks) : -1] as const).sort((a, b) => a[1] - b[1]);
  return <g className={`dots ${problem}`}>{order.map(([s, k]) => { const [x, y] = xy(s); return <path key={s.id} d={`M${x.toFixed(2)} ${y.toFixed(2)}h0`} className={k < 0 ? 'nodata' : `s${k}`} />; })}</g>;
});

interface Props { stations: Station[]; problem: Problem; selected?: Station; onSelect: (id: string) => void }

export function StationMap({ stations, problem, selected, onSelect }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const world = useRef<SVGGElement>(null);
  const behavior = useRef<ZoomBehavior<SVGSVGElement, unknown>>(null);
  const [tip, setTip] = useState<{ s: Station; x: number; y: number } | null>(null);
  const points = useMemo(() => stations.map((s) => ({ s, p: xy(s) })), [stations]);

  useEffect(() => {
    const [x, y, w, h] = VIEW;
    const z = zoom<SVGSVGElement, unknown>()
      .scaleExtent([1, 14])
      .translateExtent([[x, y], [x + w, y + h]])
      // The page must still scroll over the map: the wheel zooms only with Ctrl, touch only with two fingers.
      .filter((e) => (e.type === 'wheel' ? e.ctrlKey || e.metaKey : e.type.startsWith('touch') ? e.touches.length === 2 : !e.button && !e.ctrlKey))
      .wheelDelta((e) => -e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.004))
      .on('zoom', (e) => {
        world.current!.setAttribute('transform', e.transform.toString());
        world.current!.style.setProperty('--k', e.transform.k);
        setTip(null);
      });
    behavior.current = z;
    const el = select(svg.current!);
    el.call(z);
    // Labels keep their size and dots shrink a little when the whole map is small, as on a phone.
    const seen = new ResizeObserver(([e]) => {
      const scale = Math.min(e!.contentRect.width / w, e!.contentRect.height / h);
      svg.current!.style.setProperty('--u', String(1 / scale));
      svg.current!.style.setProperty('--dot', String(Math.min(1.15, Math.max(0.6, scale / 3))));
    });
    seen.observe(svg.current!);
    return () => { el.on('.zoom', null); seen.disconnect(); };
  }, []);

  const nearest = (e: { clientX: number; clientY: number }) => {
    const m = world.current!.getScreenCTM()!;
    const [wx, wy] = [(e.clientX - m.e) / m.a, (e.clientY - m.f) / m.d];
    let best: (typeof points)[number] | null = null;
    let dist = (16 / m.a) ** 2;
    for (const q of points) {
      const d = (q.p[0] - wx) ** 2 + (q.p[1] - wy) ** 2;
      if (d < dist) [best, dist] = [q, d];
    }
    if (!best) return null;
    const box = svg.current!.getBoundingClientRect();
    return { s: best.s, x: best.p[0] * m.a + m.e - box.left, y: best.p[1] * m.d + m.f - box.top };
  };
  const by = (k: number) => behavior.current && select(svg.current!).call(behavior.current.scaleBy, k);
  const side = tip?.s[problem];
  const ring = selected && xy(selected);

  return (
    <figure className="map">
      <svg ref={svg} viewBox={VIEW.join(' ')} role="img" aria-label={`Map of ${stations.length} stations by how often there was ${PROBLEMS[problem].ask}. The list of stations has the same figures.`}
        onPointerMove={(e: PointerEvent) => e.pointerType === 'mouse' && setTip(e.buttons ? null : nearest(e))} onPointerLeave={() => setTip(null)}
        onClick={(e) => { const hit = nearest(e); if (hit) { onSelect(hit.s.id); setTip(hit); } }} style={{ cursor: tip ? 'pointer' : undefined }}>
        <g ref={world}>
          <Ground />
          <Dots stations={stations} problem={problem} />
          {ring && <path className="ring" d={`M${ring[0]} ${ring[1]}h0`} />}
          <g className="places" aria-hidden="true">{PLACES.map(([name, lon, lat]) => { const [x, y] = xy({ lon, lat }); return <text key={name} x={x} y={y}>{name}</text>; })}</g>
        </g>
      </svg>
      <div className="zoom">
        <button type="button" onClick={() => by(1.8)} aria-label="Zoom in">+</button>
        <button type="button" onClick={() => by(1 / 1.8)} aria-label="Zoom out">−</button>
        <button type="button" onClick={() => behavior.current && select(svg.current!).call(behavior.current.transform, zoomIdentity)}>Reset</button>
      </div>
      <figcaption>
        <span>Share of usable checks with {PROBLEMS[problem].ask}</span>
        <ul className={`legend dots ${problem}`}>
          {STEPS.map((t, i) => <li key={t}><svg width="16" height="16" aria-hidden="true"><path d="M8 8h0" className={`s${i}`} /></svg>{t}</li>)}
          <li><svg width="16" height="16" aria-hidden="true"><path d="M8 8h0" className="nodata" /></svg>No usable check</li>
        </ul>
      </figcaption>
      {tip && side && (
        <div className="tip" style={{ left: tip.x, top: tip.y }} data-low={tip.y < 110 || undefined} role="status">
          <strong>{tip.s.name}</strong>
          {side.checks ? <span>{pct(side.hits, side.checks)}: {PROBLEMS[problem].hit} in {side.hits} of {side.checks} usable checks</span> : <span>No usable check in this period</span>}
          <span>{side.hit_days} of {side.days} days affected</span>
        </div>
      )}
    </figure>
  );
}
