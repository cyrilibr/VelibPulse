import type { ReplaySlot } from './api';

/** A wheel with one spoke for each of the last 24 recorded hours. A spoke is missing where nothing was captured. */
export function Mark({ slots }: { slots: ReplaySlot[] }) {
  const last = slots.slice(-96);
  const spokes = Array.from({ length: 24 }, (_, h) => last.slice(h * 4, h * 4 + 4).filter((s) => s.status === 'captured').length / 4);
  const got = last.filter((s) => s.status === 'captured').length;
  return (
    <svg className="wheel" viewBox="-16 -16 32 32" width="30" height="30" role={last.length ? 'img' : undefined} aria-hidden={last.length ? undefined : true} aria-label={last.length ? `${got} of the last ${last.length} captures on record` : undefined}>
      <circle r="14.6" fill="none" stroke="currentColor" strokeWidth="1.8" /><circle r="2.2" fill="currentColor" />
      <path d={spokes.map((v, i) => { const a = (i * Math.PI) / 12, x = Math.sin(a), y = -Math.cos(a), far = 4 + 8 * v; return v ? `M${(4 * x).toFixed(2)} ${(4 * y).toFixed(2)}L${(far * x).toFixed(2)} ${(far * y).toFixed(2)}` : ''; }).join('')} stroke="currentColor" strokeWidth="1.1" />
    </svg>
  );
}
