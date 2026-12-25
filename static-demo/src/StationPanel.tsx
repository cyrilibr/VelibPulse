import { useMemo, useRef, useState } from 'react';
import type { Problem, Reading, ReplaySlot, Station } from './api';
import { clock, dateOf, day, pct, tint } from './format';
import { byHour, change, ENOUGH, hardest, isDayOff } from './compare';
import type { Mark } from './field';
import { Glyph } from './Glyph';
import { explain, isCheck, isHit, moment, type Moment, nearest, tally } from './moment';
import type { Replay, Trend } from './replay';

export interface Selected { station: Station; trend?: Trend; error?: string }

/** One cell per dock: a bike, a free dock, or neither. The station drawn as the object it is. */
export function Docks({ m, capacity }: { m: Moment; capacity: number | null }) {
  if (m.bikes === null || m.docks === null) return <div className="docks unknown" role="img" aria-label="Bikes and docks unknown"><span>{capacity ? `${capacity} docks, contents unknown` : 'Contents unknown'}</span></div>;
  const size = Math.max(capacity ?? 0, m.bikes + m.docks);
  const kind = (i: number) => (i < (m.mechanical ?? m.bikes!) ? 'mech' : i < m.bikes! ? 'elec' : i < m.bikes! + m.docks! ? 'free' : 'other');
  return (
    <div className={`docks ${m.kind}`} role="img" aria-label={`${m.bikes} bikes, ${m.docks} free docks${size > m.bikes + m.docks ? `, ${size - m.bikes - m.docks} docks neither free nor holding a bike to rent` : ''}`}>
      {Array.from({ length: size }, (_, i) => <i key={i} className={kind(i)} />)}
    </div>
  );
}

/** Coral only for the lack of what was asked for: no free dock is no trouble to someone who needs a bike. */
const tone = (m: Moment, problem: Problem) => (isHit(m, problem) ? 'empty' : isCheck(m) ? 'available' : m.kind);
const utc = (t: string) => `${t.slice(11, 16)} UTC`;

interface Side { i: number; slot: ReplaySlot; r?: Reading; m: Moment }

/** The chain from request to rate, for this moment and for the nearest one that failed or succeeded differently. */
export function Evidence({ now, other, problem, go, then = false }: { now: Side; other: Side | null; problem: Problem; go: (i: number) => void; then?: boolean }) {
  const sides = other ? (then ? [other, now] : [now, other]) : [now]; // two moments stand in the order of the map
  // A row is shown when it says something: "fresh" and "in service" are only worth reading next to their opposite.
  const rows: [string, (s: Side) => React.ReactNode, ((s: Side) => boolean)?][] = [
    ['Capture', (s) => (s.slot.collector ? <>{s.slot.collector === 'cloud' ? 'Cloud' : 'Laptop'} collector, {s.slot.delay_s}&nbsp;s after {utc(s.slot.slot)}</> : s.slot.status === 'stale' ? 'Only an old answer' : <>None on record{s.slot.attempts ? `, ${s.slot.attempts} failed ${s.slot.attempts === 1 ? 'attempt' : 'attempts'}` : ''}</>)],
    ['Station data', (s) => (s.m.kind === 'missing' ? 'Unknown' : s.m.kind === 'stale' ? 'Too old to use' : 'Fresh'), (s) => s.m.kind !== 'missing' && s.m.kind !== 'stale'],
    ['In service', (s) => (s.m.kind === 'missing' ? 'Unknown' : s.m.kind === 'stale' ? 'Not judged' : s.m.kind === 'closed' ? 'No' : 'Yes'), (s) => s.m.kind !== 'missing' && s.m.kind !== 'closed'],
    [problem === 'bikes' ? 'Bikes' : 'Free docks', (s) => { const v = problem === 'bikes' ? s.m.bikes : s.m.docks; return v === null ? 'Unknown' : v; }],
    ['Effect on the rate', (s) => explain(s.m, s.slot, problem).counts],
    ['Source file', (s) => (s.r?.sha ? <code title="First 12 characters of the SHA-256 of the archived payload">{s.r.sha}</code> : 'None')],
  ];
  return (
    <table className="evidence">
      <thead><tr><td />{sides.map((s, k) => <th key={k} scope="col">{s === now ? <span>{day(s.slot.slot)}, {clock(s.slot.slot)}</span> : <button type="button" onClick={() => go(s.i)}>{day(s.slot.slot)}, {clock(s.slot.slot)}</button>}<b className={`k-${tone(s.m, problem)}`}>{explain(s.m, s.slot, problem).title}</b></th>)}</tr></thead>
      <tbody>{rows.filter(([, , plain]) => !plain || !sides.every(plain)).map(([name, show]) => <tr key={name}><th scope="row">{name}</th>{sides.map((s, k) => <td key={k}>{show(s)}</td>)}</tr>)}</tbody>
    </table>
  );
}

/** Everything the panel says about one station at one moment. Shared by both layouts of the prototype and the atlas. */
export function useSides({ trend }: Selected, replay: Replay, problem: Problem, then = -1) {
  if (!trend || !replay.slot) return null;
  const side = (i: number): Side => ({ i, slot: replay.slots[i]!, r: trend[i], m: moment(trend[i], problem) });
  const now = side(replay.index);
  const find = (test: (m: Moment) => boolean) => nearest(trend.length, replay.index, (i) => test(moment(trend[i], problem)));
  const zero = find((m) => isHit(m, problem)), gap = find((m) => m.kind === 'missing');
  // A zero is best explained next to a gap, and a gap next to a zero.
  const against = then >= 0 ? then : isHit(now.m, problem) ? gap : now.m.kind === 'missing' ? zero : -1;
  return { now, zero, gap, other: against >= 0 ? side(against) : null, sum: tally(trend.map((r) => moment(r, problem)), replay.slots, problem) };
}

/** When this station runs out: working days and days off by hour. Only for a station with enough evidence to be ranked. */
export function Hours({ trend, replay, problem, lack }: { trend: Trend; replay: Replay; problem: Problem; lack: string }) {
  const sets = useMemo(() => byHour(trend, replay.slots, problem), [trend, replay.slots, problem]);
  const top = hardest(sets), all = sets.flat(), hits = all.reduce((a, c) => a + c.hits, 0), checks = all.reduce((a, c) => a + c.checks, 0);
  const now = Number(clock(replay.slot!.slot).slice(0, 2)), today = isDayOff(dateOf(replay.slot!.slot)) ? 1 : 0, days = ['Weekdays', 'Weekends'], c = sets[today]![now]!;
  return (
    <>
      <h3>{top ? `Hardest on ${days[top.d]!.toLowerCase()}, ${top.h}:00 to ${top.h + 1}:00` : hits ? 'No hour stands out yet' : `Never without a ${problem === 'bikes' ? 'bike' : 'free dock'} on this timeline`}</h3>
      {hits > 0 && <><p className="hard">{top ? `${pct(top.hits, top.checks)} of the checks in that hour had ${lack}: ${top.hits} of ${top.checks}.` : `${hits} of ${checks} checks had ${lack}, all in hours with fewer than ${ENOUGH} usable checks. That is too few to call one the hardest.`}</p>
        <table className="by-hour"><caption className="sr">Share of checks with {lack} by hour</caption><colgroup><col className="names" /><col span={24} /></colgroup><thead className="sr"><tr><td />{sets[0].map((_, h) => <th key={h} scope="col">{h}:00</th>)}</tr></thead>
          <tbody>{sets.map((s, d) => <tr key={d}><th scope="row">{days[d]}</th>{s.map((c, h) => <td key={h} className={`${c.checks ? `h${tint(c.hits / c.checks)}` : 'gap-cell'}${h === now && d === today ? ' on' : ''}`} title={c.checks ? `${h}:00 to ${h + 1}:00: ${pct(c.hits, c.checks)}, ${c.hits} of ${c.checks} checks` : `${h}:00: nothing usable`}><span className="sr">{c.checks ? pct(c.hits, c.checks) : 'nothing usable'}</span></td>)}</tr>)}</tbody>
          <tfoot aria-hidden="true"><tr><td />{[0, 6, 12, 18].map((h) => <td key={h} colSpan={6}>{h}:00</td>)}</tr></tfoot></table>
        <p className="fine">Brighter means more often. Outlined, {days[today]!.toLowerCase()} at {now}:00: {c.checks ? `${pct(c.hits, c.checks)}, ${c.hits} of ${c.checks} checks` : 'nothing usable'}. Public holidays count with the weekends.</p></>}
    </>
  );
}

interface Props { selected: Selected; replay: Replay; problem: Problem; then?: number; marks?: Mark[]; onPick?: (id: string) => void; onClose: () => void; onTrace?: () => void; onCompare?: () => void }

/** The closest stations that offer what is needed at this moment, in a straight line. */
export function closest(marks: Mark[], from: { id: string; lon: number; lat: number }, problem: Problem, many = 3) {
  const cos = Math.cos((from.lat * Math.PI) / 180) * 111_320;
  return marks.filter((s) => s.id !== from.id && isCheck(s.m) && !isHit(s.m, problem))
    .map((s) => ({ s, metres: Math.hypot((s.lon - from.lon) * cos, (s.lat - from.lat) * 111_320) })).sort((a, b) => a.metres - b.metres).slice(0, many);
}
const far = (m: number) => (m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1)} km`);

export function StationPanel({ selected, replay, problem, then = -1, marks, onPick, onClose, onTrace, onCompare }: Props) {
  const { station, trend, error } = selected;
  const at = useSides(selected, replay, problem, then);
  const [full, setFull] = useState(false); // phones: half or full height
  const drag = useRef<number | null>(null);
  const go = (i: number) => { replay.play(false); replay.go(i); };
  const words = at && explain(at.now.m, at.now.slot, problem);
  const lack = problem === 'bikes' ? 'no bike' : 'no free dock';
  const value = (m: Moment) => (problem === 'bikes' ? m.bikes : m.docks) ?? '?';
  const two = at && then >= 0 ? at.other : null;
  const unused = at && at.now.m.bikes !== null && at.now.m.docks !== null ? Math.max(0, (at.now.r?.capacity ?? 0) - at.now.m.bikes - at.now.m.docks) : 0;
  const near = marks ? closest(marks, station, problem) : [];
  const counted = at && <><h3>{two ? 'Then and now' : at.other ? 'Why these two are not the same' : 'How this moment was counted'}</h3><Evidence now={at.now} other={at.other} problem={problem} go={go} then={!!two} /></>;
  const turned = two && at && { lost: `Had ${problem === 'bikes' ? 'a bike' : 'a free dock'} then, none now`, back: `Had none then, ${problem === 'bikes' ? 'a bike' : 'a free dock'} now`, still: words!.title, fine: words!.title, unknown: 'Cannot be compared' }[change(two.m, at.now.m, problem)];
  return (
    <section className={`station${full ? ' full' : ''}`} aria-label={`Station ${station.name}`} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <button type="button" className="grab" aria-expanded={full} aria-label={full ? 'Make the station panel smaller' : 'Make the station panel larger'} onClick={() => setFull(!full)}
        onPointerDown={(e) => { drag.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerUp={(e) => { const by = e.clientY - (drag.current ?? e.clientY); drag.current = null; if (Math.abs(by) > 24) { e.currentTarget.addEventListener('click', (c) => { c.stopPropagation(); }, { once: true, capture: true }); if (by > 0 && !full) onClose(); else setFull(by < 0); } }}><i /></button>
      <header>
        <h2 tabIndex={-1}>{station.name}</h2>
        <button type="button" className="close" onClick={onClose} aria-label="Close station"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg></button>
      </header>
      {!at || !words ? <p className="quiet" role="status">{error && !trend ? 'This station’s history could not be loaded. Choose it again to retry.' : 'Loading its history…'}</p> : (
        <>
          <div className="verdict">{two && <><b className={`figure k-${tone(two.m, problem)} before`}>{value(two.m)}</b><span className="sr"> then, now </span></>}<b className={`figure k-${tone(at.now.m, problem)}`}>{value(at.now.m)}</b><p><strong>{turned || words.title}</strong><span>{two ? `${value(two.m)} on ${day(two.slot.slot)}, ${clock(two.slot.slot)}` : `${day(at.now.slot.slot)}, ${clock(at.now.slot.slot)}`}</span></p></div>
          <Docks m={at.now.m} capacity={at.now.r?.capacity ?? trend!.findLast((r) => r?.capacity)?.capacity ?? null} />
          {at.now.m.bikes !== null && <p className="kinds"><span><i className="mech" />{at.now.m.mechanical ?? '?'} mechanical</span><span><i className="elec" />{at.now.m.ebike ?? '?'} electric</span><span><i className="free" />{at.now.m.docks} free</span></p>}
          {unused > 0 && <p className="fine unused"><i />{unused} {unused === 1 ? 'dock is' : 'docks are'} neither free nor holding a bike to rent</p>}
          <p className="why">{words.why}</p>
          {two && counted}
          {near.length > 0 && <div className="near"><h3>Closest {problem === 'bikes' ? 'with a bike' : 'with a free dock'}</h3><ul>{near.map(({ s, metres }) => <li key={s.id}><button type="button" onClick={() => onPick?.(s.id)}><Glyph kind={s.m.kind} problem={problem} /><span>{s.name}</span><b>{value(s.m)}</b><small>{far(metres)}</small></button></li>)}</ul></div>}
          {station[problem].ranked && <Hours trend={trend!} replay={replay} problem={problem} lack={lack} />}
          <h3>All {at.sum.slots} slots on the timeline</h3>
          <p className="sum"><b>{pct(at.sum.hits, at.sum.checks)}</b> {lack}: {at.sum.hits} of {at.sum.checks} usable checks.<br /><b>{pct(at.sum.captures, at.sum.slots)}</b> captured: {at.sum.captures} of {at.sum.slots} slots.</p>
          <p className="fine lane-key"><i className="z" />zero <i className="o" />old data <i className="c" />closed <i className="g" />not captured</p>
          <div className="jump">
            <button type="button" disabled={at.zero < 0} onClick={() => go(at.zero)}>{at.zero < 0 ? `No moment here with ${lack}` : `Nearest with ${lack}`}</button>
            <button type="button" disabled={at.gap < 0} onClick={() => go(at.gap)}>{at.gap < 0 ? 'No missing capture' : 'Nearest missing capture'}</button>
          </div>
          {!two && counted}
          <div className="jump">{onTrace && <button type="button" onClick={onTrace}>Follow through the pipeline</button>}{onCompare && <button type="button" onClick={onCompare}>Compare</button>}</div>
        </>
      )}
    </section>
  );
}
