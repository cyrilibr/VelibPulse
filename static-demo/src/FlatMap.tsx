import type { Problem } from './api';
import type { Mark } from './city';
import { Glyph } from './Glyph';
import outlines from './map.json';

const X = (lon: number) => (lon - 2.35) * Math.cos((48.86 * Math.PI) / 180) * 1000;
const Y = (lat: number) => (48.86 - lat) * 1000;
/** Drawn without WebGL. It has the same stations and symbols, but no streets, zoom or 3D. */
export function FlatMap({ marks, problem, picked, onPick }: { marks?: Mark[]; problem: Problem; picked: string | null; onPick: (id: string) => void }) {
  return (
    <svg className="flat" viewBox="-84 -48 150 96" role="img" aria-label="Simplified map of stations. The station list has the same content.">
      {outlines.communes.map((c, i) => <path key={i} className="commune" d={c.d} />)}
      {outlines.rivers.map((r, i) => <path key={i} className="river" d={r.d} />)}
      {marks?.map((s) => (
        <svg key={s.id} x={X(s.lon) - 1.3} y={Y(s.lat) - 1.3} width="2.6" height="2.6" viewBox="0 0 20 20" onClick={() => onPick(s.id)}><title>{s.name}</title><rect width="20" height="20" fill="transparent" /><Glyph kind={s.m.kind} problem={problem} /></svg>
      ))}
      {marks?.filter((s) => s.id === picked).map((s) => <circle key={s.id} className="flat-pick" cx={X(s.lon)} cy={Y(s.lat)} r="2.4" />)}
    </svg>
  );
}
