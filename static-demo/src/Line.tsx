import { type journey, reached, type Reach, type Stage } from './journey';

export const STAGE_NAMES: Record<Stage, string> = { feed: 'Vélib’ feed', cloud: 'Cloud collector', laptop: 'Laptop collector', archive: 'Raw archive', airflow: 'Airflow', postgres: 'PostgreSQL', dbt: 'dbt', published: 'Published tables', dashboard: 'This page' };
const SAY: Record<Reach, string> = { passed: 'Reached', stopped: 'Failed here', waiting: 'Not yet', idle: 'No record', unseen: 'Not visible from here' };
export const ORDER: (Stage | [Stage, Stage])[] = ['feed', ['cloud', 'laptop'], 'archive', 'postgres', 'dbt', 'published', 'dashboard'];

/** The system drawn as a transit line. A solid segment needs evidence for the chosen capture; nothing moves by itself.
 *  `facts` replaces the word "Reached" with what this capture left behind at that stop. Airflow runs the steps, so it stands over them: no data passes through it. */
export function Line({ j, picked, onPick, facts }: { j: ReturnType<typeof journey>; picked?: Stage; onPick?: (s: Stage) => void; facts?: Partial<Record<Stage, string>> }) {
  const here = reached(j);
  const stop = (s: Stage) => {
    const inside = <><span className="dot">{here === s && <i className="bead" />}</span><b>{STAGE_NAMES[s]}</b><small>{((j[s] === 'passed' || s === 'airflow' || s === 'postgres') && facts?.[s]) || SAY[j[s]]}</small></>;
    return onPick ? <button type="button" key={s} className={`stop r-${j[s]}`} aria-pressed={picked === s} onClick={() => onPick(s)}>{inside}</button> : <span key={s} className={`stop r-${j[s]}`}>{inside}</span>;
  };
  return <ol className={`line-map${j.archive === 'passed' ? ' stored' : ''}`}>{ORDER.map((s) => (Array.isArray(s) ? <li key="collectors" className="fork">{s.map(stop)}<i className={`join r-${j.archive}`} /></li> : <li key={s} className={`seg r-${j[s]}`}>{stop(s)}</li>))}<li className="over">{stop('airflow')}</li></ol>;
}
