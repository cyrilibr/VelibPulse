import { useState } from 'react';
import { TrialReport } from '../classic/Collection';
import { type Collector, type CollectionReply, DEMO, type ReplaySlot, STATIC_DEMO, type StateReply, type Station, useApi } from './api';
import { ago, at, clock, day, n, pct } from './format';
import { journey, reached, type Stage, wasted } from './journey';
import { Line, ORDER, STAGE_NAMES } from './Line';
import type { Replay } from './replay';
import { useWide, windows } from './Thread';

const secs = (x: number | null | undefined) => (x === null || x === undefined ? 'unknown' : x < 120 ? `${Number(x.toFixed(1))} s` : `${Math.round(x / 60)} min`);
const KEPT: Record<string, string> = { captured: 'Captured', frozen: 'A repetition', stale: 'Old data' };
const words = (s: string | null) => s?.replaceAll('_', ' ') ?? '';

export default function Pipeline({ reply, replay, station, minute }: { reply: StateReply; replay: Replay; station: Station | null; minute: number }) {
  const { state: s, collectors } = reply;
  const { data, error } = useApi<CollectionReply>('/api/collection', `${s.publication_id} ${minute}`);
  const { slot } = replay;
  const [chosen, choose] = useState<Stage | null>(null);
  const [all, showAll] = useState(false);
  if (!slot) return <p className="quiet wait" role="status">Loading…</p>;
  const j = journey(slot, s);
  const end = reached(j);
  const stage = chosen ?? (j.archive === 'passed' ? 'archive' : 'feed');
  const gone = j.archive !== 'passed', old = slot.status === 'stale', refused = old && !slot.sha, again = slot.status === 'frozen';
  const stop = ORDER.findIndex((x) => x === stage || (Array.isArray(x) && x.includes(stage))); // the fork is 1.35 columns wide
  return (
    <div className="page pipeline">
      <h1 tabIndex={-1}>{gone ? 'There is no capture here.' : refused ? 'Only an old answer came.' : old ? 'No station had reported lately.' : again ? 'The feed repeated itself.' : slot.stations === 0 ? 'Waiting for the next publication.' : end === 'dashboard' ? 'From the feed to this page.' : `Stopped at ${STAGE_NAMES[end]}.`}</h1>
      <p className="lead">{gone
        ? <>The database holds nothing for {day(slot.slot)}, {clock(slot.slot)}. {slot.attempts ? `${slot.attempts} ${slot.attempts === 1 ? 'request' : 'requests'} failed${slot.reason ? `: ${words(slot.reason)}` : ''}.` : slot.cloud === 'missed' ? 'Neither collector has a request on record for those 15 minutes.' : 'The laptop has no request on record, and no file from the cloud collector has arrived for it.'} The feed keeps no history, so only a capture made at the time can fill this gap.</>
        : refused ? <>The feed did answer for {day(slot.slot)}, {clock(slot.slot)}, but by its own time stamp that answer was more than 15 minutes old. It is archived, left out of every rate, and never shown as if it were current.</>
        : old ? <>The feed did answer for {day(slot.slot)}, {clock(slot.slot)}, but no station in it had reported within 90 minutes. The answer is stored, and left out of every rate.</>
        : again ? <>The answer for {day(slot.slot)}, {clock(slot.slot)} repeats an earlier one, and no station had reported since. It is stored, and left out of every rate: a repetition says nothing new.</>
        : <>The capture of {day(slot.slot)}, {clock(slot.slot)}{station ? <>, which holds the counts of <b>{station.name}</b></> : ''}. A solid line means the database holds proof of that step. Move the timeline to follow another one.</>}</p>
      <Line j={j} picked={stage} onPick={choose} facts={{
        feed: slot.latency_ms ? `Answered in ${n(slot.latency_ms)} ms` : undefined, cloud: KEPT[slot.cloud ?? ''], laptop: KEPT[slot.laptop ?? ''],
        archive: slot.sha ? `File ${slot.sha.slice(0, 7)}` : 'Kept', airflow: 'Runs the capture on the laptop, the import and the publication', postgres: refused ? 'Refused, too old' : slot.rows_total === null ? undefined : `${n(slot.rows_total)} rows, ${n(slot.rows_rejected ?? 0)} set aside`,
        ...(slot.stations > 0 && { dbt: `${n(slot.bikes_checks)} usable`, published: `${n(slot.stations)} stations` }), dashboard: slot.slot === replay.slots[replay.latest]?.slot ? 'Latest shown' : 'Shown now' }} />
      <div className="stage-detail" data-off={stop < 0 || undefined} style={{ '--x': stop < 2 ? stop / 7.35 : (stop + 0.35) / 7.35 } as React.CSSProperties}><Detail stage={stage} reply={reply} slot={slot} replay={replay} data={data} /></div>

      <Rails replay={replay} reply={reply} />

      <div className="two">
        <div><section aria-labelledby="inc-h">
          <h2 id="inc-h">Observed incidents</h2>
          <p className="lead">{s.origin === 'live' ? 'Recorded by the health check on the live system. These really happened.' : 'Recorded by the health check on the synthetic data.'}</p>
          {!data ? <p className="quiet">{error ? 'Could not be loaded. The page tries again every minute.' : 'Loading…'}</p> : data.incidents.length === 0 ? <p>None recorded.</p> : (
            <ol className="events">{[...data.incidents].sort((a, b) => Number(!!a.resolved_at) - Number(!!b.resolved_at)).slice(0, all ? undefined : 8).map((i) => <li key={i.code + i.opened_at} className={i.resolved_at ? '' : 'open'}><time>{at(i.opened_at)}</time><b>{words(i.code)}{i.resolved_at ? `, resolved ${at(i.resolved_at)}` : ', still open'}</b><p>{i.detail}</p></li>)}</ol>
          )}
          {data && !all && data.incidents.length > 8 && <button type="button" className="plain" onClick={() => showAll(true)}>Show {n(data.incidents.length - 8)} more</button>}
        </section>
      {data && <section aria-labelledby="pub-h">
        <h2 id="pub-h">Publications</h2>
        <p className="lead">dbt builds everything beside the current tables and tests it. Only a build that passes replaces them.</p>
        <Builds data={data} />
      </section>}
        </div>
        {data?.drill && 'steps' in data.drill && (
          <section className="drill" aria-labelledby="drill-h">
            <h2 id="drill-h">Simulated failure</h2>
            <p className="lead">A drill of {at(data.drill.run_at)}. The collector and PostgreSQL really were stopped, but with a mock feed and a separate test database. No live capture was involved.</p>
            <ol className="events">{data.drill.steps.map((x) => <li key={x.step}><time>{x.t_s} s</time><b>{x.step.replace(/^./, (c) => c.toUpperCase())}</b><p>{outcome(x.result)}</p></li>)}</ol>
          </section>
        )}
      </div>
      {data && !DEMO && <div className="trial"><TrialReport trial={data.trial} live={s.origin === 'live'} /></div>}
      {collectors.length === 0 && <p>No collector has reported.</p>}
    </div>
  );
}

/** Plain words for a drill result. Unknown shapes are shown as they are rather than dropped. */
function outcome(r: unknown): string {
  if (typeof r !== 'object' || r === null) return String(r);
  return Object.entries(r).filter(([, v]) => !(Array.isArray(v) && !v.length)).map(([k, v]) => `${words(k.replace(/_s$/, ''))}: ${typeof v === 'object' ? JSON.stringify(v).replace(/[[\]"]/g, '').replaceAll('_', ' ') : String(v).trim()}${k.endsWith('_s') ? ' s' : ''}`).join(', ') || 'nothing left behind';
}

function Detail({ stage, reply: { state: s, collectors, sync }, slot, replay, data }: { stage: Stage; reply: StateReply; slot: ReplaySlot; replay: Replay; data?: CollectionReply }) {
  const { slots } = replay;
  const count = (test: (x: ReplaySlot) => boolean) => slots.filter(test).length;
  const who = (c: Collector | undefined, last: string | null): [string, React.ReactNode][] => c ? [['Captured', `${n(c.captured)} of ${n(c.known)} slots known (${pct(c.captured, c.known)})`], ['Lost', n(c.lost)], ['Old or repeated data', n(c.stale)], ['95% arrive within', secs(c.delay_p95_s)], ['Latest capture', DEMO ? at(last) : ago(last, s.now)], ['Active since', at(c.active_from)]] : [];
  const cloud = collectors.find((c) => c.collector === 'cloud'), laptop = collectors.find((c) => c.collector === 'local');
  const about: Record<Stage, [string, [string, React.ReactNode][]]> = {
    feed: ['The public GBFS feed gives the current state of every station and nothing older. It promises a refresh every minute; this project asks once every 15 minutes.', [['This slot', { captured: 'New data', frozen: 'Repeated its previous answer', stale: 'Old data', failed: 'Every request failed', missed: 'No request on record', pending: 'Not over yet' }[slot.status]], ['Response time', slot.latency_ms ? `${n(slot.latency_ms)} ms` : 'unknown'], ['Repeated answers this week', n(count((x) => x.status === 'frozen'))], ['Slots with only failures', n(count((x) => x.status === 'failed'))]]],
    cloud: [cloud ? 'A Google Apps Script captures every slot, also while the laptop is off. Its files are copied here and checked before they count.' : 'Unknown from here. No cloud file has reached this computer, which says nothing about whether the cloud collector itself is running.', cloud ? [...who(cloud, s.last_cloud_capture), ['Not copied here yet', n(cloud.awaiting)]] : [['Last look for files', sync ? at(sync.at) : 'never'], ['Drive folder found', sync ? (sync.source_found ? 'yes' : 'no') : 'unknown'], ['Last successful copy', sync?.last_success_at ? at(sync.last_success_at) : 'never']]],
    laptop: ['Captures only while this computer is awake. It and the cloud collector cover for each other.', who(laptop, s.last_local_capture)],
    archive: ['The exact bytes of each answer are kept, compressed, under a name made from their hash. Everything after this can be rebuilt from here.', [['Payload SHA-256', slot.sha ? <code key="c">{slot.sha}…</code> : slot.status === 'stale' ? 'kept, but not readable from here' : 'no file'], ['Captured by', slot.collector ? (slot.collector === 'cloud' ? 'Cloud collector' : 'Laptop collector') : slot.cloud === 'stale' ? 'Cloud collector' : slot.laptop === 'stale' ? 'Laptop collector' : 'nobody'], ['Requested after the slot began', secs(slot.delay_s)], ['Slots this week with a file', `${n(count((x) => !!x.sha || x.status === 'stale'))} of ${n(slots.length)}`]]],
    airflow: ['Runs the schedules: capture every 15 minutes, cloud import 4 minutes later, publication at 7 minutes past the hour. This page reads only the published database, so it cannot tell whether Airflow is running now.', [['Running now', 'not visible from here'], ['Requests here without new data', n(wasted(slot))], ['Last recorded problem', words(slot.reason) || 'none']]],
    postgres: ['Checks every row before it is stored. A row that breaks a rule is set aside with its reason instead of being corrected.', [...(!DEMO && slot.loaded_at ? [['Reached this database', at(slot.loaded_at)] as [string, React.ReactNode]] : []), ['Stations in this capture', slot.rows_total === null ? 'none' : n(slot.rows_total)], ['Rows set aside', slot.rows_rejected === null ? 'none' : n(slot.rows_rejected)], ['Partial capture', slot.partial ? 'yes' : 'no'], ['Rows set aside this week', n(slots.reduce((a, x) => a + (x.rows_rejected ?? 0), 0))]]],
    dbt: ['Turns stored rows into rates and tests them. A failed test stops the publication.', [['Latest build', words(s.last_build) || 'none'], ['Took', data?.publications[0] ? `${data.publications[0].seconds} s` : 'unknown'], ['Failed or rolled back', data ? n(data.publications.filter((p) => p.status !== 'published').length) : 'unknown']]],
    published: ['Every rate, count and history in this interface comes from these tables. They are swapped in as a whole, so a reader never sees half a build.', [['Stations at this slot', n(slot.stations)], ['Usable for bikes', n(slot.bikes_checks)], ['Left out: closed or too old', n(slot.stations - slot.bikes_checks)], ['Usable for docks', n(slot.docks_checks)], ['Covers slots up to', at(s.published_up_to)], ...(DEMO ? [] : [['First published', slot.first_published ? at(slot.first_published) : 'not yet'], ...(slot.first_published ? [['Slot to publication', secs((Date.parse(slot.first_published) - Date.parse(slot.slot)) / 1000)]] : [])] as [string, React.ReactNode][])]],
    dashboard: [STATIC_DEMO ? 'In the local system this reads PostgreSQL through a read-only account on localhost. This hosted demo serves pre-exported static JSON fixtures of the synthetic city directly in your browser.' : 'Reads through an account that cannot write, served only to this computer.', [['Publication shown', s.publication_id ?? 'none'], ['Data origin', s.origin ?? 'unknown'], ['Slots in the timeline', n(slots.length)]]],
  };
  const [text, facts] = about[stage];
  return <><div><h2>{STAGE_NAMES[stage]}</h2><p>{text}</p></div><dl>{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></>;
}

/** The two collectors, slot by slot. The strips stand exactly above the timeline, so a gap in one lines up with a gap in the other. */
function Rails({ replay, reply }: { replay: Replay; reply: StateReply }) {
  const { slots, index } = replay, wide = useWide();
  const day_ = windows(slots).find((x) => index >= x.from && index < x.to);
  const w = wide && slots.length >= 96 ? { from: 0, to: slots.length, offset: 0, columns: slots.length } : day_;
  if (!w) return null;
  const mine = slots.slice(w.from, w.to), sure = (v: string | null) => !!v && v !== 'awaiting_sync' && v !== 'pending';
  // Quarter hours since the last build: not on the timeline yet, and not to be passed over in silence.
  const later = reply.slots.filter((x) => x.status !== 'pending' && Date.parse(x.slot) > Date.parse(reply.state.published_up_to ?? '')), awaited = mine.some((x) => x.cloud === 'awaiting_sync');
  const row = (name: string, key: 'cloud' | 'laptop') => {
    const got = mine.filter((x) => x[key] === 'captured').length, known = mine.filter((x) => sure(x[key])).length, due = mine.filter((x) => x[key] === 'awaiting_sync').length;
    const path = (test: (v: string) => boolean, y = 0, h = 100) => mine.map((x, i) => (test(x[key] ?? 'none') ? `M${i + w.offset} ${y}h1v${h}h-1z` : '')).join('');
    return <div className="rail"><span><b>{name}</b> {known ? `${n(got)} of ${n(known)}` : 'unknown'}{due > 0 && `, ${n(due)} awaited`}</span><div role="img" aria-label={`${name}: ${known ? `${got} of ${known} slots captured` : 'unknown'}${due ? `, ${due} not copied here yet` : ''}`}>
      <svg viewBox={`0 0 ${w.columns} 100`} preserveAspectRatio="none" aria-hidden="true"><path className="q-captured" d={path((v) => v === 'captured')} /><path className="q-stale" d={path((v) => v === 'stale' || v === 'frozen', 50, 50)} /><path className="q-failed" d={path((v) => v === 'failed', 0, 30)} /><path className="q-missed" d={path((v) => v === 'missed', 92, 8)} /><path className="q-awaited" d={path((v) => v === 'awaiting_sync' || v === 'pending', 46, 8)} /></svg><em className="cursor" style={{ left: `${((index - w.from + w.offset + 0.5) * 100) / w.columns}%` }} /></div></div>;
  };
  return (
    <section aria-labelledby="rail-h"><h2 id="rail-h">Two collectors, one record</h2>
      <p className="lead">One capture from either is enough. A quarter of an hour is lost only when neither delivered it.</p>
      {row('Cloud', 'cloud')}{row('Laptop', 'laptop')}
      <p className="fine rail-key">Full height: captured. Lower half: old or repeated data. Upper third: failed. A line at the foot: nothing on record.{awaited && ' A line at half height: the cloud file may still come.'}</p>
      {later.length > 0 && <p className="fine rail-key">The timeline ends at the last publication. Of the {n(later.length)} quarter hours since then{later.length >= 95 ? ', looking back one day' : ''}, {n(later.filter((x) => x.status === 'captured').length)} have a capture on this computer.</p>}</section>
  );
}

function Builds({ data }: { data: CollectionReply }) {
  if (!data.publications.length) return <p>Nothing has been published yet.</p>;
  const top = Math.max(...data.publications.map((p) => p.seconds), 1);
  return (
    <div className="scroll" tabIndex={0} role="group" aria-labelledby="pub-h"><table className="rank builds"><thead><tr><th scope="col">Finished</th><th scope="col">Result</th><th scope="col">Took</th><th scope="col">Covers up to</th></tr></thead>
      <tbody>{data.publications.slice(0, 8).map((p) => <tr key={p.finished_at}><th scope="row">{at(p.finished_at)}</th><td>{words(p.status)}{p.detail && <span className="quiet">. {p.detail}</span>}</td><td><span className="bar-cell"><i style={{ width: `${(p.seconds / top) * 100}%` }} /></span>{p.seconds} s</td><td>{p.as_of_slot ? at(p.as_of_slot) : ''}</td></tr>)}</tbody></table></div>
  );
}
