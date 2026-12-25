import { scaleLinear } from 'd3-scale';
import { line } from 'd3-shape';
import { Fragment, useDeferredValue, useMemo, useState } from 'react';
import { type Hour, type Period, type Problem, type StateReply, type Station, type StationsReply, useApi } from './api';
import { plain } from './Atlas';
import { at, byDay, type Cell, clock, day, n, pct, PERIODS, PROBLEMS, TINTS, tint } from './format';
import { worst as worstOf } from './compare';
import { moment, tally } from './moment';
import { type Replay, useHistory } from './replay';
import type { Change } from './route';
import { bars, draw, windows } from './Thread';

interface Props { reply: StateReply; replay: Replay; problem: Problem; params: URLSearchParams; set: Change; stations: Station[]; onPick: (id: string) => void; onRecord: () => void }
const parisDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' });
const dayOf = (slot: string) => parisDay.format(new Date(slot));
const hourOf = (slot: string) => Number(clock(slot).slice(0, 2));
const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);

export default function Patterns({ reply: { state }, replay, problem, params, set, stations: everyone, onPick, onRecord }: Props) {
  const version = state.publication_id;
  const asked = params.get('when') as Period | null;
  const period: Period = asked && asked in PERIODS ? asked : 'all';
  const { data, error } = useApi<StationsReply>(`/api/stations?period=${period}`, version);
  const { data: hourly } = useApi<{ hours: Hour[] }>('/api/hours', version);
  const net = data?.network;
  const [hits, checks] = net ? (problem === 'bikes' ? [net.pickup_empty, net.pickup_eligible] : [net.return_full, net.return_eligible]) : [0, 0];
  const hours = hourly?.hours ?? [];
  const judged = data?.stations.filter((s) => s[problem].checks).length ?? 0;
  const compare = (params.get('compare') ?? '').split(',').filter((id) => everyone.some((s) => s.id === id)).slice(0, 3);
  return (
    <div className="page patterns">
      <div className="ask-answer">
      <h1 tabIndex={-1}>How often is there{' '}
        <Pick label="Problem" value={problem} onChange={(v) => set({ problem: v === 'bikes' ? null : v }, 'replace')} options={Object.entries(PROBLEMS).map(([k, v]) => [k, v.ask])} />{' '}
        <Pick label="Period" value={period} onChange={(v) => set({ when: v === 'all' ? null : v }, 'replace')} options={Object.entries(PERIODS).map(([k, v]) => [k, v.ask])} />?
      </h1>
      <div className="answer" aria-live="polite">
        {error ? <p>These figures could not be loaded. They load again when new results are published.</p> : !data ? <p>Loading…</p> : !net ? <p>No such hour has passed since collection began on {at(state.first_slot)}. Choose another period.</p> : (
          <>
            <b className={`figure ${hits ? 'k-empty' : ''}`}>{pct(hits, checks)}</b>
            <p>of usable checks {PROBLEMS[problem].found}: {n(hits)} of {n(checks)}, across {n(judged)} stations.{judged < data.stations.length && ` The other ${n(data.stations.length - judged)} had no usable check.`} Each check weighs the same. {PERIODS[period].meaning}</p>
            <p><b>{pct(net.fresh_station_coverage ?? 0)} coverage.</b> That is the share of station checks due in this period that came back fresh. The rest is unknown, and is not counted as good or bad.</p>
          </>
        )}
      </div>
      </div>

      <Heat hours={hours} problem={problem} replay={replay} all={period === 'all'} onMap={() => set({ view: 'atlas', station: null })} />
      <div className="two">
        <Profile hours={hours} problem={problem} all={period === 'all'} start={replay.slot ? hourOf(replay.slot.slot) : 8} />
        <Fleet replay={replay} />
      </div>
      <Ranking data={data} problem={problem} period={period} onPick={onPick} onRecord={onRecord} />
      <Compare ids={compare} stations={everyone} ranked={(data?.stations ?? []).filter((s) => s[problem].ranked)} problem={problem} replay={replay} version={version} set={set} onPick={onPick} />
      <Unknown replay={replay} />
    </div>
  );
}

function Pick({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return <span className="pick"><span aria-hidden="true">{options.find(([k]) => k === value)?.[1]}</span><select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>{options.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></span>;
}

const RECENT = 14;
/** A real table: every figure can be read without colour. The outlined hour is the one selected in the timeline. */
function Heat({ hours, problem, replay, all, onMap }: { hours: Hour[]; problem: Problem; replay: Replay; all: boolean; onMap: () => void }) {
  const { slots, go, play } = replay;
  const [whole, setWhole] = useState(false);
  const days = useMemo(() => byDay(hours, problem).reverse(), [hours, problem]);
  const first = useMemo(() => { const m = new Map<string, number>(); slots.forEach((s, i) => { const k = `${dayOf(s.slot)} ${hourOf(s.slot)}`; if (!m.has(k)) m.set(k, i); }); return m; }, [slots]);
  const now = replay.slot ? `${dayOf(replay.slot.slot)} ${hourOf(replay.slot.slot)}` : '';
  const jump = (i: number) => { play(false); go(i); };
  // Half an hour can beat a full one by luck of what was captured, so only complete hours compete, and only once there is a day's worth of them.
  const full = (c: Cell | null): c is Cell => !!c?.checks && c.expected >= 4 && c.fresh >= c.expected;
  const worst = useMemo(() => sum(days, (d) => d.cells.filter(full).length) < 24 ? null : days.flatMap((d) => d.cells.map((c, h) => ({ d: d.day, h, c }))).reduce<{ d: string; h: number; c: Cell } | null>((a, x) => (full(x.c) && x.c.hits / x.c.checks > (a ? a.c.hits / a.c.checks : 0) ? { ...x, c: x.c } : a), null), [days]);
  const inside = worst && first.get(`${worst.d} ${worst.h}`), high = useMemo(() => worstOf(slots, problem), [slots, problem]);
  const arrows = (e: React.KeyboardEvent<HTMLTableElement>) => {
    const by = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key], [d, h] = ((e.target as HTMLElement).dataset.at ?? '').split(' ').map(Number);
    if (!by || h === undefined) return;
    e.preventDefault();
    for (let k = 1; k < 24; k++) { const next = e.currentTarget.querySelector<HTMLElement>(`[data-at="${d! + k * by[0]!} ${h + k * by[1]!}"]`); if (next) { next.focus(); return; } }
  };
  const body = useMemo(() => {
    const shown = whole ? days : days.slice(0, RECENT), stop = shown.some((d) => now.startsWith(d.day)) && first.has(now) ? now : [...first.keys()].at(-1); // one tab stop for the whole table
    return shown.map((d, row) => (
      <tr key={d.day}><th scope="row">{day(`${d.day}T12:00:00Z`)}</th>
        {d.cells.map((c, h) => {
          if (!c) return <td key={h} />;
          const at = `${d.day} ${h}`, i = first.get(at), share = c.checks ? c.hits / c.checks : 0;
          const says = c.checks ? `${pct(c.hits, c.checks)}: ${n(c.hits)} of ${n(c.checks)} checks. ${c.fresh} of ${c.expected} captures usable.` : `${c.expected} captures due, none usable.`;
          const text = !c.checks ? '' : c.hits ? (100 * share).toFixed(share < 0.0995 ? 1 : 0).replace('0.0', '<0.1') : 0;
          return <td key={h} className={`${c.checks ? `h${tint(share)}` : 'gap-cell'}${now === at ? ' on' : ''}${c.checks && c.fresh < c.expected ? ' part' : ''}`} title={says}>
            {i === undefined ? <>{text}<span className="sr">{c.checks ? '' : 'none usable'}</span></> : <button type="button" data-at={`${row} ${h}`} tabIndex={at === stop ? 0 : -1} aria-label={c.checks ? `${text} percent: ${says.slice(says.indexOf(':') + 2)}` : says} aria-current={now === at || undefined} onClick={() => jump(i)}>{text}</button>}</td>;
        })}
      </tr>));
  }, [days, whole, now, first]);
  return (
    <section aria-labelledby="heat-h">
      <h2 id="heat-h">{worst ? `Worst on ${day(`${worst.d}T12:00:00Z`)} between ${worst.h}:00 and ${worst.h + 1}:00` : 'Hour by hour'}</h2>
      <p className="lead">{worst && <>Then <b>{pct(worst.c.hits, worst.c.checks)}</b> of usable checks {PROBLEMS[problem].found}, the highest of all hours with every capture in. </>}Each cell is that percentage for one hour, all stations together. Hours that are still on the timeline can be selected{high >= 0 && <>, or <button type="button" className="inline" onClick={() => { jump(inside ?? high); onMap(); }}>{inside === undefined ? 'open the worst moment of the timeline on the map' : 'open the worst one on the map'}</button></>}.{!all && ' The table always shows every hour, whatever period the question names.'}</p>
      <p className="tints" aria-hidden="true">{TINTS.map((t, k) => <span key={t}><i className={`h${k}`} />{t}</span>)}<span><i className="h1 part" />Some captures missing</span><span><i className="gap-cell" />None usable</span></p>
      <div className="scroll" tabIndex={0} role="group" aria-labelledby="heat-h">
        <table className="heat" onKeyDown={arrows}>
          <thead><tr><th scope="col">Paris time</th>{Array.from({ length: 24 }, (_, h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>{body}</tbody>
        </table>
      </div>
      {days.length > RECENT && <button type="button" className="plain" onClick={() => setWhole(!whole)}>{whole ? `Show the last ${RECENT} days` : `Show all ${n(days.length)} days`}</button>}
    </section>
  );
}

/** Same hour, different days: weekdays against weekends. An hour without data breaks the line. */
function Profile({ hours, problem, all, start }: { hours: Hour[]; problem: Problem; all: boolean; start: number }) {
  const [at, setAt] = useState(start);
  const sets = useMemo(() => [false, true].map((weekend) => {
    const mine = hours.filter((h) => [0, 6].includes(new Date(`${h.day}T12:00:00Z`).getUTCDay()) === weekend);
    return { days: new Set(mine.filter((h) => h.fresh).map((h) => h.day)).size, points: Array.from({ length: 24 }, (_, h) => { const x = mine.filter((k) => k.hour === h); return { days: x.filter((k) => k.fresh).length, hits: sum(x, (k) => k[`${problem}_hits`]), checks: sum(x, (k) => k[`${problem}_checks`]) }; }) };
  }), [hours, problem]);
  const known = Array.from({ length: 24 }, (_, h) => sets.some((s) => s.points[h]!.checks)).filter(Boolean).length;
  const top = Math.max(0.05, ...sets.flatMap((s) => s.points.map((p) => (p.checks ? p.hits / p.checks : 0))));
  const y = scaleLinear([0, top], [100, 4]).nice(3);
  const draw = line<{ hits: number; checks: number }>().defined((p) => p.checks > 0).x((_, i) => (i + 0.5) / 0.24).y((p) => y(p.hits / p.checks));
  const names = ['Monday to Friday', 'Saturday and Sunday'];
  const marks = y.ticks(3).filter((t) => t > 0);
  return (
    <section aria-labelledby="prof-h">
      <h2 id="prof-h">Weekdays against weekends</h2>
      <p className="lead">Share of checks that {PROBLEMS[problem].found}, by hour. Public holidays count with their weekday.{!all && ' All hours are shown, whatever period the question names.'} So far this rests on {n(sets[0]!.days)} {sets[0]!.days === 1 ? 'weekday' : 'weekdays'} and {n(sets[1]!.days)} {sets[1]!.days === 1 ? 'day' : 'days'} at the weekend{known < 24 && `, and only ${known} of 24 hours have data`}.</p>
      <Plot label={`Hour, ${names.join(' and ')}`} value={at} max={23} onChange={setAt} marks={marks.map((t) => [y(t), pct(t)])} says={`${at}:00. ${sets.map((s, i) => `${names[i]}: ${pct(s.points[at]!.hits, s.points[at]!.checks)}`).join('. ')}`}
        x={(at + 0.5) / 0.24} wide={1 / 0.24} ticks={[0, 6, 12, 18].map((h) => [h / 0.24, `${h}:00`])}>
        {sets.map((s, i) => <Fragment key={i}><path className={i ? 'l-second' : 'l-first'} d={draw(s.points) ?? ''} />{s.points.map((p, h) => p.checks > 0 && !s.points[h - 1]?.checks && !s.points[h + 1]?.checks && <path key={h} className={`lone ${i ? 'l-second' : 'l-first'}`} d={`M${(h + 0.5) / 0.24} ${y(p.hits / p.checks)}h.01`} />)}</Fragment>)}
      </Plot>
      <table className="keys-table"><thead><tr><td /><th scope="col">{at}:00 to {at + 1}:00</th><th scope="col">Checks</th><th scope="col">Days seen</th></tr></thead>
        <tbody>{sets.map((s, i) => <tr key={i}><th scope="row"><i className={i ? 'k-second' : 'k-first'} />{names[i]}</th><td>{pct(s.points[at]!.hits, s.points[at]!.checks)}</td><td>{n(s.points[at]!.checks)}</td><td>{s.points[at]!.days}</td></tr>)}</tbody></table>
    </section>
  );
}

/** Bikes standing at stations, split as the feed splits them. */
function Fleet({ replay }: { replay: Replay }) {
  const { slots, index, slot } = replay;
  const top = Math.max(1, ...slots.map((s) => Math.max(s.mechanical ?? 0, s.ebike ?? 0)));
  const y = scaleLinear([0, top], [100, 4]).nice(3);
  const X = (i: number) => ((i + 0.5) / slots.length) * 100;
  const draw = (key: 'mechanical' | 'ebike') => line<Replay['slots'][number]>().defined((s) => s.typed > 0).x((_, i) => X(i)).y((s) => y(s[key] ?? 0))(slots) ?? '';
  const ticks = windows(slots).filter((w) => w.to - w.from > 40 || slots.length < 96).map((w): [number, string] => [X(w.from), slots.length < 96 ? clock(slots[w.from]!.slot) : day(slots[w.to - 1]!.slot).replace(/ [A-Z][a-z]+$/, '')]);
  if (!slot) return null;
  return (
    <section aria-labelledby="fleet-h">
      <h2 id="fleet-h">Mechanical and electric</h2>
      <p className="lead">Bikes standing at open stations with fresh data, over the published week. Bikes being ridden are not in the feed.</p>
      <Plot label="Time, mechanical and electric bikes" value={index} max={slots.length - 1} onChange={(i) => { replay.play(false); replay.go(i); }} marks={y.ticks(3).filter((t) => t > 0).map((t) => [y(t), n(t)])} x={X(index)} ticks={ticks}
        says={`${day(slot.slot)}, ${clock(slot.slot)}. ${slot.typed ? `${n(slot.mechanical ?? 0)} mechanical, ${n(slot.ebike ?? 0)} electric` : 'Not captured'}`}>
        <path className="l-bike" d={draw('mechanical')} /><path className="l-elec" d={draw('ebike')} />
      </Plot>
      <table className="keys-table"><thead><tr><td /><th scope="col">{day(slot.slot)}, {clock(slot.slot)}</th><th scope="col">Share</th><th scope="col">Stations</th></tr></thead>
        <tbody>{(['mechanical', 'ebike'] as const).map((k) => <tr key={k}><th scope="row"><i className={k === 'ebike' ? 'k-elec' : 'k-bike'} />{k === 'ebike' ? 'Electric' : 'Mechanical'}</th><td>{slot.typed ? n(slot[k] ?? 0) : 'unknown'}</td><td>{slot.typed ? pct(slot[k] ?? 0, (slot.mechanical ?? 0) + (slot.ebike ?? 0)) : ''}</td><td>{n(slot.typed)}</td></tr>)}</tbody></table>
    </section>
  );
}

interface PlotProps { label: string; value: number; max: number; onChange: (i: number) => void; marks: [number, string][]; ticks: [number, string][]; x: number; /** Width of one step in percent, when a step is wide enough to be a band. */ wide?: number; says: string; children: React.ReactNode }
/** Lines with a cursor that works by pointer and keyboard alike, because it is a slider. */
function Plot({ label, value, max, onChange, marks, ticks, x, wide, says, children }: PlotProps) {
  const move = (e: React.PointerEvent<HTMLElement>) => { const r = e.currentTarget.getBoundingClientRect(); onChange(Math.max(0, Math.min(max, Math.floor(((e.clientX - r.left) / r.width) * (max + 1))))); };
  return (
    <div className="plot">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">{marks.map(([y]) => <path key={y} className="rule" d={`M0 ${y}H100`} />)}<path className="rule base" d="M0 100H100" />{children}</svg>
      {marks.map(([y, t]) => <span key={y} className="mark-y" style={{ top: `${y}%` }}>{t}</span>)}
      {ticks.map(([tx, t]) => <span key={tx} className={`tick-x${tx < 1 ? ' first' : ''}`} style={{ left: `${tx}%` }}>{t}</span>)}
      <i className={wide ? 'band' : 'cursor'} style={{ left: `${x}%`, width: wide && `${wide}%` }} />
      <input type="range" aria-label={label} min={0} max={max} value={value} aria-valuetext={says} onChange={(e) => onChange(Number(e.target.value))} onPointerDown={(e) => { e.preventDefault(); e.currentTarget.focus(); e.currentTarget.setPointerCapture(e.pointerId); move(e); }} onPointerMove={(e) => { if (e.buttons) move(e); }} />
    </div>
  );
}

const NEED = [['checks', 24, 'usable checks'], ['days', 3, 'different days'], ['coverage', 0.7, 'of the period covered']] as const;

/** Every ranked station as one bar, worst first. Shows how unequal the network is, which a top ten cannot. */
function Spread({ rows, half, problem, onPick }: { rows: Station[]; half: Set<string>; problem: Problem; onPick: (id: string) => void }) {
  const [near, setNear] = useState(0);
  const rate = (s: Station) => s[problem].hits / s[problem].checks, top = Math.max(0.01, rate(rows[0]!)), W = rows.length, never = rows.filter((x) => !x[problem].hits).length;
  const s = rows[Math.min(near, W - 1)]!, at = (e: React.PointerEvent) => { const r = e.currentTarget.getBoundingClientRect(); return Math.max(0, Math.min(W - 1, Math.floor(((e.clientX - r.left) / r.width) * W))); };
  return (
    <div className="spread">
      <p aria-live="polite" style={{ left: `clamp(0%, ${(100 * (near + 0.5)) / W}%, 100% - 17rem)` }}><b>{s.name}</b>, {near + 1} of {n(W)}: {pct(s[problem].hits, s[problem].checks)}</p>
      <div className="field" onPointerMove={(e) => setNear(at(e))} onClick={() => onPick(s.id)}>
        <svg viewBox={`0 0 ${W} 100`} preserveAspectRatio="none" aria-hidden="true">{[true, false].map((mine) => <path key={String(mine)} className={mine ? 'half' : ''} d={rows.map((x, i) => { const h = Math.max(1, (100 * rate(x)) / top); return rate(x) && half.has(x.id) === mine ? `M${i} ${100 - h}h.8v${h}h-.8z` : ''; }).join('')} />)}<rect x={near} width="1" height="100" /></svg>
        <input type="range" aria-label="Station, from worst to best" min={0} max={W - 1} value={near} aria-valuetext={`${s.name}: ${pct(s[problem].hits, s[problem].checks)}`} onChange={(e) => setNear(Number(e.target.value))} onKeyDown={(e) => { if (e.key === 'Enter') onPick(s.id); }} />
      </div>
      <p className="ends"><span><i />{n(half.size)} stations, half of all shortages</span>{never > 0 && <span>{n(never)} never seen with {PROBLEMS[problem].ask.replace('to rent', '').trim()}</span>}</p>
    </div>
  );
}

function Ranking({ data, problem, period, onPick, onRecord }: { data?: StationsReply; problem: Problem; period: Period; onPick: (id: string) => void; onRecord: () => void }) {
  const [best, setBest] = useState(false);
  const [count, setCount] = useState(10);
  const rows = useMemo(() => (data?.stations ?? []).filter((s) => s[problem].ranked).sort((a, b) => (best ? 1 : -1) * (a[problem].hits / a[problem].checks - b[problem].hits / b[problem].checks) || b[problem].checks - a[problem].checks || a.id.localeCompare(b.id)), [data, problem, best]);
  const down = useMemo(() => [...rows].sort((a, b) => b[problem].hits / b[problem].checks - a[problem].hits / a[problem].checks), [rows, problem]);
  // The fewest stations that together hold half of all shortages.
  const all = sum(rows, (s) => s[problem].hits);
  const half = useMemo(() => { let got = 0; const ids = new Set<string>(); for (const s of [...rows].sort((a, b) => b[problem].hits - a[problem].hits)) { if (got * 2 >= all) break; got += s[problem].hits; ids.add(s.id); } return ids; }, [rows, problem, all]);
  const rest = sum(data?.stations ?? [], (s) => s[problem].hits) - all; // at stations without the evidence to be ranked
  if (!data) return null;
  const max = { checks: Math.max(0, ...data.stations.map((s) => s[problem].checks)), days: Math.max(0, ...data.stations.map((s) => s[problem].days)), coverage: Math.max(0, ...data.stations.map((s) => s[problem].coverage ?? 0)) };
  return (
    <section aria-labelledby="rank-h">
      <h2 id="rank-h">{!rows.length ? 'No ranking yet' : all ? `Half of all ${PROBLEMS[problem].hit} checks come from ${n(half.size)} of ${n(rows.length)}${rest ? ' ranked' : ''} stations` : 'No station ran out'}</h2>
      {!rows.length ? (
        <div className="need">
          <p className="lead">A ranking built on a few hours would mostly rank luck, so {period === 'all' ? 'no station is ranked' : `no station is ranked ${PERIODS[period].ask}`} until one meets all three limits. The limits were chosen before any result was seen.</p>
          <dl>{NEED.map(([k, need, name]) => { const have = max[k]; return <div key={k} className={have >= need ? 'met' : ''}><dt>{k === 'coverage' ? pct(need) : need} {name}</dt><dd><i><b style={{ width: `${Math.min(100, (have / need) * 100)}%` }} /></i>{have >= need ? 'Met: ' : 'Best station so far: '}{k === 'coverage' ? pct(have) : have}</dd></div>; })}</dl>
          <p>What is known already is not hidden: single moments, every hour above, and each station’s own history are all there to read.</p>
        </div>
      ) : (
        <>
          <p className="lead">Every bar is one station, by its share of checks that {PROBLEMS[problem].found}. {rows.length === data.stations.length ? 'All' : `${n(rows.length)} of ${n(data.stations.length)}`} stations have the evidence to be ranked: 24 usable checks on 3 or more days, covering 70% of the period. {rest > 0 && `The others had ${n(rest)} more ${PROBLEMS[problem].hit} checks. `}<button type="button" className="inline" onClick={onRecord}>See where they are</button></p>
          <Spread rows={down} half={half} problem={problem} onPick={onPick} />
          <div className="pair" role="group" aria-label="Order"><button type="button" aria-pressed={!best} onClick={() => setBest(false)}>Most often {PROBLEMS[problem].hit}</button><button type="button" aria-pressed={best} onClick={() => setBest(true)}>Least often {PROBLEMS[problem].hit}</button></div>
          <div className="scroll" tabIndex={0} role="group" aria-labelledby="rank-h">
            <table className="rank"><thead><tr><th scope="col">Station</th><th scope="col">Share of checks {PROBLEMS[problem].hit}</th><th scope="col">Checks</th><th scope="col">Days {PROBLEMS[problem].hit}</th><th scope="col">Coverage</th></tr></thead>
              <tbody>{rows.slice(0, count).map((s) => { const x = s[problem]; return <tr key={s.id}><th scope="row"><button type="button" onClick={() => onPick(s.id)}>{s.name}</button></th><td>{pct(x.hits, x.checks)}</td><td>{n(x.hits)} of {n(x.checks)}</td><td>{x.hit_days} of {x.days}</td><td>{pct(x.coverage ?? 0)}</td></tr>; })}</tbody></table>
          </div>
          {count < rows.length && <button type="button" className="plain" onClick={() => setCount(count + 20)}>Show {Math.min(20, rows.length - count)} more</button>}
        </>
      )}
    </section>
  );
}

function Compare({ ids, stations, ranked, problem, replay, version, set, onPick }: { ids: string[]; stations: Station[]; ranked: Station[]; problem: Problem; replay: Replay; version: number | null; set: Change; onPick: (id: string) => void }) {
  const [find, setFind] = useState('');
  const wanted = plain(useDeferredValue(find).trim());
  const found = wanted ? stations.filter((s) => !ids.includes(s.id) && (plain(s.name).includes(wanted) || s.code?.toLowerCase().includes(wanted))).slice(0, 6) : [];
  const put = (next: string[]) => set({ compare: next.length ? next.join(',') : null }, 'replace');
  const worst = [...ranked].sort((a, b) => b[problem].hits / b[problem].checks - a[problem].hits / a[problem].checks).slice(0, 3);
  return (
    <section aria-labelledby="cmp-h">
      <h2 id="cmp-h">Compare stations</h2>
      <p className="lead">Up to three, over the same week as the timeline below. Bikes stand above the line and free docks hang below it.</p>
      {ids.map((id) => <Row key={id} station={stations.find((s) => s.id === id)!} problem={problem} replay={replay} version={version} onPick={onPick} drop={() => put(ids.filter((x) => x !== id))} />)}
      {ids.length < 3 && (
        <div className="add">
          <label>Add a station<input type="search" value={find} placeholder="Name or code" autoComplete="off" onChange={(e) => setFind(e.target.value)} /></label>
          {found.map((s) => <button type="button" key={s.id} onClick={() => { put([...ids, s.id]); setFind(''); }}>{s.name}</button>)}
          {wanted && !found.length && <span className="quiet">No station matches.</span>}
          {!ids.length && !wanted && worst.length === 3 && <button type="button" onClick={() => put(worst.map((s) => s.id))}>Compare the three most often {PROBLEMS[problem].hit}</button>}
        </div>
      )}
    </section>
  );
}

function Row({ station, problem, replay, version, onPick, drop }: { station: Station; problem: Problem; replay: Replay; version: number | null; onPick: (id: string) => void; drop: () => void }) {
  const { trend, error } = useHistory(station.id, version, replay.slots);
  const N = replay.slots.length;
  const x = useMemo(() => tally((trend ?? []).map((r) => moment(r, problem)), replay.slots, problem), [trend, replay.slots, problem]);
  const m = moment(trend?.[replay.index], problem);
  return (
    <div className="cmp">
      <div><button type="button" onClick={() => onPick(station.id)}>{station.name}</button><p>{!trend ? 'Loading this station' : m.bikes === null ? 'Not captured at this time' : `${m.bikes} bikes, ${m.docks} free docks`}</p>{trend && <p>{pct(x.hits, x.checks)} of {n(x.checks)} checks {PROBLEMS[problem].hit}</p>}</div>
      {trend ? <Pulse bars={bars(replay.slots, { key: '', from: 0, to: N, offset: 0, columns: N }, trend, true, 1)} at={replay.index} /> : <p className="quiet">{error ? 'Could not be loaded.' : 'Loading…'}</p>}
      <button type="button" className="close" aria-label={`Remove ${station.name}`} onClick={drop}>Remove</button>
    </div>
  );
}
function Pulse({ bars: all, at }: { bars: ReturnType<typeof bars>; at: number }) {
  const p = draw(all), W = all.length;
  return (
    <div className="pulse"><svg viewBox={`0 0 ${W} 100`} preserveAspectRatio="none" aria-hidden="true"><path className="up" d={p.up} /><path className="down" d={p.down} /><path className="off" d={p.off} /><path className="old" d={p.old} /><path className="zero" d={p.zero} /><path className="base" d={p.base} /></svg>
      {runsOf(all, (b) => b.gap).map(([from, to]) => <i key={from} className="void" style={{ left: `${(100 * from) / W}%`, width: `${(100 * (to - from)) / W}%` }} />)}<i className="cursor" style={{ left: `${(100 * (at + 0.5)) / W}%` }} /></div>
  );
}
const runsOf = <T,>(xs: T[], test: (x: T) => boolean) => xs.reduce<[number, number][]>((out, x, i) => { if (test(x)) { const last = out.at(-1); if (last?.[1] === i) last[1]++; else out.push([i, i + 1]); } return out; }, []);

/** The moments no figure above can speak for. */
function Unknown({ replay }: { replay: Replay }) {
  const { slots } = replay;
  const gaps = runsOf(slots, (s) => s.status !== 'captured').sort((a, b) => b[1] - b[0] - (a[1] - a[0]));
  const lost = sum(gaps, ([a, b]) => b - a);
  if (!slots.length) return null;
  return (
    <section aria-labelledby="gap-h">
      <h2 id="gap-h">{lost ? `${n(lost)} of ${n(slots.length)} moments cannot be judged` : 'Every moment of this week was captured'}</h2>
      {lost > 0 && <><p className="lead">The timeline holds {n(slots.length)} quarter hours. At these nothing usable was captured, so no figure on this page speaks for them. Longest first.</p>
        <ul className="gaps">{gaps.slice(0, 12).map(([a, b]) => <li key={a}><button type="button" onClick={() => { replay.play(false); replay.go(a); }}><b>{day(slots[a]!.slot)}, {clock(slots[a]!.slot)}</b> {(b - a) * 15 < 60 ? `${(b - a) * 15} min` : `${((b - a) / 4).toLocaleString('en-GB')} h`}</button></li>)}{gaps.length > 12 && <li className="quiet">and {gaps.length - 12} more</li>}</ul></>}
    </section>
  );
}
