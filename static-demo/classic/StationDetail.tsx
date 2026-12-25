import { useEffect, useRef, useState } from 'react';
import { type Problem, type Reading, type Station, useApi } from '../src/api';
import { at, clock, day, pct, READING, runs } from '../src/format';

const H = 250, TOP = 14, BOTTOM = 26, LEFT = 34;

export function StationDetail({ station, version }: { station: Station; problem: Problem; version: unknown }) {
  const { data, error } = useApi<{ trend: Reading[] }>(`/api/station/${encodeURIComponent(station.id)}`, version);
  const trend = data?.trend;
  const usable = trend?.filter((r) => r.state === 'valid') ?? [];
  return (
    <section className="detail" aria-labelledby="detail-h">
      <h2 id="detail-h">{station.name}</h2>
      <p className="fine">
        {station.code && <>Station {station.code}. </>}
        No bike in {pct(station.bikes.hits, station.bikes.checks)} of checks, no free dock in {pct(station.docks.hits, station.docks.checks)}, for the period chosen above.
      </p>
      {error && !trend ? <p>This station’s history could not be loaded.</p> : !trend ? <p>Loading…</p> : usable.length === 0 ? (
        <p>None of the last {trend.length} slots has a usable reading for this station.</p>
      ) : (
        <>
          <Chart trend={trend} name={station.name} />
          <ul className="legend chart-legend">
            <li><i className="key k-bikes" />Bikes</li>
            <li><i className="key k-docks" />Free docks</li>
            <li><i className="key k-gap" />No usable reading</li>
            <li><i className="key k-empty" />No bike left</li>
            <li><i className="key k-full" />No dock left</li>
          </ul>
          <p className="fine">Last 7 days at most: {usable.length} of {trend.length} slots usable. White space under the top line is docks that were neither free nor holding a bike available to rent.</p>
          <details>
            <summary>Show the readings and their source files</summary>
            <div className="scroll tall" tabIndex={0}>
              <table className="plain">
                <thead><tr><th scope="col">Slot</th><th scope="col">Reading</th><th scope="col">Bikes</th><th scope="col">Mechanical</th><th scope="col">Electric</th><th scope="col">Free docks</th><th scope="col">Capacity</th><th scope="col">Station reported</th><th scope="col">Payload SHA-256</th></tr></thead>
                <tbody>{[...trend].reverse().map((r) => <tr key={r.slot}><td>{at(r.slot)}</td><td>{READING[r.state]}</td><td>{r.bikes}</td><td>{r.mechanical}</td><td>{r.ebike}</td><td>{r.docks}</td><td>{r.capacity}</td><td>{r.last_reported && at(r.last_reported)}</td><td><code>{r.sha}</code></td></tr>)}</tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}

function Chart({ trend, name }: { trend: Reading[]; name: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const seen = new ResizeObserver(([e]) => setWidth(Math.max(280, e!.contentRect.width)));
    seen.observe(box.current!);
    return () => seen.disconnect();
  }, []);
  const most = Math.max(5, ...trend.map((r) => Math.max(r.capacity ?? 0, (r.bikes ?? 0) + (r.docks ?? 0))));
  const x = (i: number) => LEFT + (i * (width - LEFT)) / trend.length;
  const y = (v: number) => H - BOTTOM - (v * (H - BOTTOM - TOP)) / most;
  const parts = runs(trend);
  /** Outline of the band between two values, held for the whole slot because nothing is known in between. */
  const steps = ([a, b]: [number, number], f: (r: Reading) => number) => trend.slice(a, b + 1).map((r, i) => `${x(a + i)} ${y(f(r))}L${x(a + i + 1)} ${y(f(r))}`);
  const band = (run: [number, number], lo: (r: Reading) => number, hi: (r: Reading) => number) => `M${steps(run, hi).join('L')}L${steps(run, lo).map((s) => s.split('L').reverse().join('L')).reverse().join('L')}Z`;
  const bikes = (r: Reading) => r.bikes ?? 0;
  const both = (r: Reading) => (r.bikes ?? 0) + (r.docks ?? 0);
  const marks = (test: (r: Reading) => boolean, at: number, cls: string) => trend.map((r, i) => (r.state === 'valid' && test(r) ? <rect key={i} className={cls} x={x(i)} y={at} width={x(i + 1) - x(i) + 0.3} height={5} /> : null));
  const every = trend.length > 288 ? 24 : trend.length > 96 ? 6 : 3;
  const step = most > 40 ? 20 : most > 16 ? 10 : 5;
  const h = hover === null ? null : trend[hover];
  return (
    <div className="chart" ref={box}>
      <svg width={width} height={H} role="img" aria-label={`Bikes and free docks at ${name} over the last ${trend.length} slots. The readings below have the same figures.`}
        onPointerMove={(e) => { const i = Math.floor(((e.clientX - e.currentTarget.getBoundingClientRect().left - LEFT) / (width - LEFT)) * trend.length); setHover(i >= 0 && i < trend.length ? i : null); }} onPointerLeave={() => setHover(null)}>
        <defs><pattern id="gap" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" className="gap-ground" /><rect width="1.5" height="6" className="gap-line" /></pattern></defs>
        {trend.map((r, i) => (r.state === 'valid' ? null : <rect key={i} fill="url(#gap)" x={x(i)} y={TOP} width={x(i + 1) - x(i) + 0.3} height={H - BOTTOM - TOP} />))}
        {Array.from({ length: Math.floor(most / step) + 1 }, (_, i) => i * step).map((v) => <g key={v}><line className="grid" x1={LEFT} x2={width} y1={y(v)} y2={y(v)} /><text className="tick" x={LEFT - 8} y={y(v) + 4} textAnchor="end">{v}</text></g>)}
        {parts.map((run) => (
          <g key={run[0]}>
            <path className="a-bikes" d={band(run, () => 0, bikes)} />
            <path className="a-docks" d={band(run, bikes, both)} />
            <path className="l-bikes" d={`M${steps(run, bikes).join('L')}`} />
            <path className="l-cap" d={`M${steps(run, (r) => r.capacity ?? both(r)).join('L')}`} />
          </g>
        ))}
        {marks((r) => r.bikes === 0, H - BOTTOM, 'm-empty')}
        {marks((r) => r.docks === 0, TOP - 8, 'm-full')}
        {trend.map((r, i) => {
          const t = clock(r.slot);
          if (!t.endsWith(':00') || Number(t.slice(0, 2)) % every || x(i) > width - 40) return null;
          return <text key={i} className="tick" x={x(i)} y={H - 6}>{t === '00:00' ? day(r.slot).replace(',', '') : t}</text>;
        })}
        {hover !== null && <line className="cross" x1={x(hover + 0.5)} x2={x(hover + 0.5)} y1={TOP} y2={H - BOTTOM} />}
      </svg>
      {h && hover !== null && (
        <div className="tip" style={{ left: Math.min(Math.max(x(hover), 90), width - 90), top: TOP + 4 }} data-low>
          <strong>{at(h.slot)}</strong>
          {h.state === 'valid' ? <><span>{h.bikes} bikes{h.ebike !== null && h.mechanical !== null ? `, ${h.ebike} electric` : ''}</span><span>{h.docks} free docks of {h.capacity ?? 'unknown'}</span></> : <span>{READING[h.state]}</span>}
        </div>
      )}
    </div>
  );
}
