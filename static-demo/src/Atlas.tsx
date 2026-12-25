import { useEffect, useMemo, useState } from 'react';
import type { Problem, ReplaySlot, Station } from './api';
import type { City, Mark } from './city';
import { type Change, change, CHANGES, dayName, likeDay, why, worst } from './compare';
import { clock, day, n } from './format';
import { Glyph, kindName, kindsFor } from './Glyph';
import { isCheck, isHit, type Kind } from './moment';
import { hasRows } from './replay';
import { phone, RAMP } from './theme';
import { Icon } from './Thread';

export const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const SHOWN = 60;
export type Scope = 'now' | 'two' | 'all';

interface Props {
  stations: Station[]; marks?: Mark[]; problem: Problem; setProblem: (p: Problem) => void; hidden: Kind[]; setHidden: (k: Kind[]) => void; picked: string | null; onPick: (id: string) => void;
  scope: Scope; setScope: (s: Scope) => void;
  /** Two moments: which group of stations stands out, and where the earlier moment can go. */
  group: Change | null; setGroup: (g: Change | null) => void; slots: ReplaySlot[]; index: number; then: number; setThen: (i: number) => void;
  point: (k: Kind | Change | null) => void;
  city: City | null; flat: boolean; up: boolean; tilt: (on: boolean) => void; home: () => void;
  light: boolean; setLight: (on: boolean) => void; calm: boolean; setCalm: (on: boolean) => void; loading: boolean; late: boolean;
}

const byName = new Intl.Collator('fr', { numeric: true }).compare;
/** The two symbols of a change, as they stand on either side of the line. */
const PAIR = (c: Change, p: Problem): [Kind, Kind] | null => { const no: Kind = p === 'bikes' ? 'empty' : 'full'; return c === 'lost' ? ['available', no] : c === 'back' ? [no, 'available'] : c === 'still' ? [no, no] : c === 'fine' ? ['available', 'available'] : null; };
/** Two snapshots are known, not what happened between them, so the words name two states and no event. */
const SAY = (c: Change, p: Problem) => { const x = p === 'bikes' ? 'a bike' : 'a free dock'; return { lost: `Had ${x}, now none`, back: `Had none, now ${x}`, still: 'None at either time', fine: `Had ${x} both times`, unknown: 'Cannot be compared' }[c]; };

export function Atlas(p: Props) {
  const { stations, marks, problem, hidden, picked, scope, group, slots, index, then } = p;
  const [late] = useState(p.late);
  const [open, setOpen] = useState(() => !phone());
  useEffect(() => { if (picked && phone()) setOpen(false); }, [picked]); // the station's sheet covers the list
  const [many, setMany] = useState(SHOWN);
  const [find, setFind] = useState('');
  const [list, setList] = useState(false);
  const listing = list || find.trim() !== '';
  const two = scope === 'two', kinds = kindsFor(problem);
  const counts = useMemo(() => Object.fromEntries(kinds.map((k) => [k, marks?.filter((x) => x.m.kind === k).length ?? 0])) as Record<Kind, number>, [marks, problem]);
  const moved = useMemo(() => { const c = { lost: 0, back: 0, still: 0, fine: 0, unknown: 0, missing: 0, stale: 0, closed: 0 }; if (two) for (const s of marks ?? []) if (s.was) { const k = change(s.was, s.m, problem); c[k]++; if (k === 'unknown') c[why(s.was, s.m)]++; } return c; }, [two, marks, problem]);
  const both = two && !!marks?.[0]?.was;
  const checks = marks?.filter((s) => isCheck(s.m)).length ?? 0, hits = marks?.filter((s) => isHit(s.m, problem)).length ?? 0;
  // The list always holds the same stations as the map: same moment, same filters. Trouble comes first, a search goes by name.
  const found = useMemo(() => {
    if (!listing) return [];
    const q = plain(find.trim()), codes = new Map(stations.map((s) => [s.id, s.code]));
    return (marks ?? []).filter((s) => (two ? !group || (s.was && change(s.was, s.m, problem) === group) : !hidden.includes(s.m.kind)) && (!q || plain(s.name).includes(q) || codes.get(s.id)?.toLowerCase().includes(q)))
      .sort((a, b) => (q ? 0 : Number(isHit(b.m, problem)) - Number(isHit(a.m, problem))) || byName(a.name, b.name));
  }, [listing, find, marks, hidden, problem, stations, two, group]);
  const ranked = stations.filter((s) => s[problem].ranked).length;
  const best = stations.reduce((a, s) => (s[problem].checks > a.checks ? s[problem] : a), { checks: 0, days: 0 } as Station['bikes']);
  const count = (m: Mark['m'] | undefined) => (problem === 'bikes' ? m?.bikes : m?.docks) ?? '?';
  const arrows = (e: React.KeyboardEvent) => {
    if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || !listing) return;
    const all = [...document.querySelectorAll<HTMLElement>('#find, .found button')], i = all.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    all[i + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
    e.preventDefault();
  };
  const thing = problem === 'bikes' ? 'a bike' : 'a free dock';
  const like = useMemo(() => likeDay(slots, index), [slots, index]), high = useMemo(() => worst(slots, problem), [slots, problem]);
  const unsure: Kind = moved.missing >= Math.max(moved.stale, moved.closed) && moved.missing ? 'missing' : moved.stale > moved.closed ? 'stale' : 'closed';
  const jumps: [string, number][] = [['An hour before', index - 4], ...[like, index - 96].filter((i, k, all) => i >= 0 && all.indexOf(i) === k).map((i): [string, number] => [`${dayName(slots[i]!.slot)}, same time`, i]), ['The worst of this timeline', high]];
  return (
    <>
      <h1 className="sr" tabIndex={-1}>Atlas of stations</h1>
      <section className={`tools${open ? ' open' : ''}${late ? ' late' : ''}`} aria-label="Find and filter stations" onKeyDown={arrows}>
        <div className="need-pair" role="group" aria-label="What you need">
          <button type="button" aria-pressed={problem === 'bikes'} onClick={() => p.setProblem('bikes')}>Get a bike</button>
          <button type="button" aria-pressed={problem === 'docks'} onClick={() => p.setProblem('docks')}>Return a bike</button>
          <button type="button" className="fold" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close' : 'Find and filter'}</button>
        </div>
        <div className="more">
          <div className="find">
            <Icon d="M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M15.5 15.5 20 20" />
            <input id="find" type="search" placeholder="Station name or code" aria-label="Find a station by name or code" autoComplete="off" value={find} onChange={(e) => setFind(e.target.value)} />
            <button type="button" aria-pressed={list} onClick={() => setList(!list)}>List</button>
          </div>
          <div className="scope" role="group" aria-label="What the map shows">
            {([['now', 'This moment'], ['two', 'Then and now'], ['all', 'Whole record']] as const).map(([k, t]) => <button key={k} type="button" aria-pressed={scope === k} disabled={k === 'two' && slots.length < 2} onClick={() => p.setScope(k)}>{t}</button>)}
          </div>
          {listing ? (
            <div className="found">
              <p className="quiet" role="status">{!marks ? (p.loading ? 'Loading…' : 'The stations could not be loaded.') : found.length === 0 ? 'No station matches. Try part of a street name, or clear the filters.' : `${n(found.length)} ${found.length === 1 ? 'station' : 'stations'}${found.length > many ? `, first ${many} shown` : ''}`}</p>
              <ul>{found.slice(0, many).map((s) => <li key={s.id}><button type="button" aria-current={s.id === picked || undefined} onClick={() => p.onPick(s.id)}><Glyph kind={s.m.kind} problem={problem} /><span>{s.name}</span><span className="sr">{kindName(s.m.kind, problem)}</span><b>{both ? `${count(s.was)} to ${count(s.m)}` : count(s.m)}</b></button></li>)}</ul>
              {found.length > many && <button type="button" className="plain" onClick={() => setMany(many + 200)}>Show {Math.min(200, found.length - many)} more</button>}
            </div>
          ) : scope === 'now' ? (
            <>
              <p className="headline">{!marks ? ' ' : checks ? <><b>{n(checks - hits)}</b> of {n(checks)} stations have {thing}</> : 'No station can be judged at this moment'}</p>
              <fieldset className="legend"><legend className="sr">Kinds of station on the map</legend>
                {kinds.filter((k, i) => i < 3 || !marks || counts[k] || hidden.includes(k)).map((k) => (
                  <label key={k} onPointerEnter={() => p.point(k)} onPointerLeave={() => p.point(null)}><input type="checkbox" checked={!hidden.includes(k)} onChange={() => p.setHidden(hidden.includes(k) ? hidden.filter((x) => x !== k) : [...hidden, k])} />
                    <Glyph kind={k} problem={problem} up={p.up} /><b>{marks ? n(counts[k]) : ''}</b><span>{kindName(k, problem)}</span></label>
                ))}
              </fieldset>
            </>
          ) : scope === 'two' ? (
            <>
              <p className="headline">{!both ? ' ' : moved.unknown === marks!.length ? 'Nothing to compare: one moment was not captured' : <><b>{n(moved.lost)}</b> had {thing} then and have none now, <b>{n(moved.back)}</b> the reverse</>}</p>
              <ul className="ledger">{CHANGES.map((c) => { const pair = PAIR(c, problem); return (
                <li key={c}><button type="button" aria-pressed={group === c} onClick={() => p.setGroup(group === c ? null : c)} onPointerEnter={() => p.point(c)} onPointerLeave={() => p.point(null)}>
                  <span className="turn">{(pair ?? [unsure]).map((k, i) => <Glyph key={i} kind={k} problem={problem} up={p.up} />)}</span><b>{both ? n(moved[c]) : ''}</b><span>{SAY(c, problem)}{c === 'unknown' && both && moved.unknown > 0 && <small>{[moved.missing && `${n(moved.missing)} not captured`, moved.stale && `${n(moved.stale)} too old`, moved.closed && `${n(moved.closed)} out of service`].filter(Boolean).join(', ')}</small>}</span></button></li>); })}</ul>
              <div className="jumps"><span>Then:</span>{jumps.map(([t, i]) => { const s = slots[i], can = i >= 0 && hasRows(s) && i !== index; return <button key={t} type="button" aria-pressed={i === then} disabled={!can} title={s ? `${day(s.slot)}, ${clock(s.slot)}${hasRows(s) ? '' : ': not captured'}` : 'Outside the record'} onClick={() => p.setThen(i)}>{t}</button>; })}</div>
              <p className="fine">Faint stations did not change. A thin coral ring marks one that had none at the other moment. The data does not say why.</p>
            </>
          ) : ranked ? (
            <div className="ramp"><p>Share of usable checks with {problem === 'bikes' ? 'no bike' : 'no free dock'}, for {n(ranked)} stations with enough evidence.</p>
              <ul>{['Never', 'Up to 10%', '10 to 25%', '25 to 50%', 'Over 50%'].map((t, i) => <li key={t}><i style={{ background: RAMP[i], width: 8 + i * 4, height: 8 + i * 4 }} />{t}</li>)}{ranked < stations.length && <li><i className="few" />Not enough evidence ({n(stations.length - ranked)})</li>}</ul></div>
          ) : (
            <div className="lack"><p><b>Not enough evidence yet.</b> A station needs 24 usable checks on 3 different days, covering 70% of the time. The best so far has {best.checks} {best.checks === 1 ? 'check' : 'checks'} on {best.days} {best.days === 1 ? 'day' : 'days'}.</p><p>The map keeps showing the selected moment.</p></div>
          )}
          {p.up && scope !== 'all' && <p className="key"><svg viewBox="0 0 12 44" width="12" height="44" aria-hidden="true"><rect x="2" y="1" width="8" height="42" className="frame" /><rect x="2" y="22" width="8" height="21" className="lit" /></svg>Height is the number of docks. The lit part is {problem === 'bikes' ? 'bikes to rent' : 'docks still free'}.</p>}
        </div>
      </section>
      {!p.flat && (
        <div className="camera" role="group" aria-label="Map view">
          <button type="button" onClick={() => p.tilt(!p.up)} title={p.up ? 'Look straight down' : 'Look across the city'}>{p.up ? '2D' : '3D'}<span className="sr"> view</span></button>
          <button type="button" className="zoom" onClick={() => p.city?.map.zoomIn()} aria-label="Zoom in" title="Zoom in"><Icon d="M12 5v14M5 12h14" /></button>
          <button type="button" className="zoom" onClick={() => p.city?.map.zoomOut()} aria-label="Zoom out" title="Zoom out"><Icon d="M5 12h14" /></button>
          <button type="button" onClick={p.home} aria-label="Show all of Paris, north up" title="All of Paris, north up"><Icon d="M12 4 17 19.5 12 16 7 19.5z" /></button>
          <details><summary aria-label="Display settings" title="Display settings"><Icon d="M4 8h9M17 8h3M4 16h3M11 16h9M15 5.5v5M9 13.5v5" /></summary>
            <div><label><input type="checkbox" checked={p.light} onChange={(e) => p.setLight(e.target.checked)} />Lighter map, for slower computers</label>
              <label><input type="checkbox" checked={p.calm} onChange={(e) => p.setCalm(e.target.checked)} />No animation</label></div>
          </details>
        </div>
      )}
    </>
  );
}
