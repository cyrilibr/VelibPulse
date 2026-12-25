import type { Problem } from './api';
import type { Kind } from './moment';

/** The map symbols again, for legends and lists. Each kind has its own shape, so colour is never needed to tell them apart. */
export function Glyph({ kind, problem, up = false }: { kind: Kind; problem: Problem; up?: boolean }) {
  const lack = kind === (problem === 'bikes' ? 'empty' : 'full');
  const tone = lack ? 'g-alert' : kind === 'available' || kind === 'empty' || kind === 'full' ? 'g-ok' : 'g-mute';
  if (up) return (
    <svg className={`glyph ${tone}`} viewBox="-12 -12 24 24" width="20" height="20" aria-hidden="true" stroke="currentColor" strokeWidth="1.6" fill="none">
      {kind === 'closed' ? <path d="M0-10V10M-4-9H4" strokeWidth="2" /> : kind === 'missing' ? <path d="M0-10V10" strokeWidth="2.4" strokeDasharray="3 3" />
        : <><rect x="-3.4" y="-10" width="6.8" height="20" />{!lack && <rect x="-3.4" y={kind === 'available' ? 0 : -10} width={kind === 'stale' ? 3.4 : 6.8} height={kind === 'available' ? 10 : 20} fill="currentColor" />}</>}
    </svg>
  );
  return (
    <svg className={`glyph ${tone}`} viewBox="-12 -12 24 24" width="20" height="20" aria-hidden="true">
      {kind === 'available' && <circle r="6.6" fill="currentColor" />}
      {lack && <circle r="7" fill="none" stroke="currentColor" strokeWidth="3.4" />}
      {(kind === 'full' || kind === 'empty') && !lack && <rect x="-6.4" y="-6.4" width="12.8" height="12.8" fill="currentColor" />}
      {kind === 'closed' && <path d="M-5-5 5 5M5-5-5 5" stroke="currentColor" strokeWidth="2.4" />}
      {kind === 'stale' && <><circle r="6" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M0 6A6 6 0 0 1 0-6Z" fill="currentColor" /></>}
      {kind === 'missing' && <circle r="6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeDasharray="2.6 2.6" />}
    </svg>
  );
}
/** What can be used comes first, then the lack of it, then what is left out of the count. */
export const kindsFor = (problem: Problem): Kind[] => (problem === 'bikes' ? ['available', 'full', 'empty', 'closed', 'stale', 'missing'] : ['available', 'empty', 'full', 'closed', 'stale', 'missing']);
/** A station without free docks still has bikes to rent. The names say so, because the two needs disagree about it. */
export const kindName = (kind: Kind, problem: Problem) => ({
  available: 'Bikes and free docks', empty: problem === 'bikes' ? 'No bike' : 'Free docks, no bike', full: problem === 'bikes' ? 'Bikes, no free dock' : 'No free dock',
  closed: 'Not in service', stale: 'Data too old', missing: 'Not captured' })[kind];
