import { type Collector, type CollectionReply, type Slot, type StateReply, useApi } from '../src/api';
import { ago, at, n, pct } from '../src/format';
import { Rail, RailLegend } from './Rail';

const WHO = { cloud: 'Cloud collector', local: 'Laptop collector' };
const utcDay = (t: string) => t.slice(0, 10);

export function Collection({ reply: { state: s, collectors } }: { reply: StateReply }) {
  const { data, error } = useApi<CollectionReply>('/api/collection', s.now);
  const cloud = collectors.find((c) => c.collector === 'cloud');
  const days = new Map<string, Slot[]>();
  for (const x of data?.slots ?? []) days.set(utcDay(x.slot), [...(days.get(utcDay(x.slot)) ?? []), x]);
  if (!s.expected) return <section className="empty"><h1>Collection has not started</h1><p>The first 15-minute slot has not ended yet. Results of each slot appear here.</p></section>;
  return (
    <div className="collection">
      <section className="question">
        <h1>How complete is the data?</h1>
        <div className="answer">
          <p><strong>{pct(s.captured, s.expected)}</strong> of the {n(s.expected)} slots due since {at(s.first_slot)} have a fresh capture. {n(s.lost)} are lost and {n(s.stale)} came with old or unchanged source data.</p>
          <p className="fine">A slot is 15 minutes. Every slot counts, including those when this computer was off. The feed has no history, so a lost slot stays lost.</p>
        </div>
      </section>

      <section aria-labelledby="who-h">
        <h2 id="who-h">Who captured, and when it arrived</h2>
        <div className="scroll" tabIndex={0} role="group" aria-labelledby="who-h">
          <table className="plain facts">
            <thead><tr><th scope="col">Step</th><th scope="col">Share</th><th scope="col">Slots</th><th scope="col">Latest</th><th scope="col">What it tells you</th></tr></thead>
            <tbody>
              <Who c={cloud} name={WHO.cloud} last={s.last_cloud_capture} now={s.now} tells="Works all day, also when this computer is off" />
              <Who c={collectors.find((c) => c.collector === 'local')} name={WHO.local} last={s.last_local_capture} now={s.now} tells="Works only while this computer is awake" />
              <tr><th scope="row">Copied from the cloud</th><td /><td>{cloud?.awaiting ? `${n(cloud.awaiting)} not here yet` : ''}</td><td>{ago(s.last_cloud_import, s.now)}</td><td>When cloud files last entered the database here</td></tr>
              <tr><th scope="row">Published</th><td>{pct(s.captured, s.expected)}</td><td>{n(s.captured)} of {n(s.expected)} from either collector</td><td>{ago(s.last_publication, s.now)}</td><td>Results cover slots up to {at(s.published_up_to)}</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      {data ? (
        <>
          <section aria-labelledby="days-h">
            <h2 id="days-h">Slot by slot</h2>
            <RailLegend />
            <div className="days">
              {[...days].reverse().map(([d, slots]) => (
                <div className="day" key={d}><h3>{d}</h3><Rail slots={fill(d, slots)} state={s} label={`${d} UTC`} ticks={false} /></div>
              ))}
              <div className="day hours-axis" aria-hidden="true"><span /><div className="rail-row"><span /><span>{['00:00', '06:00', '12:00', '18:00'].map((h) => <span key={h}>{h}</span>)}</span></div></div>
            </div>
            <p className="fine">Each row is one UTC day from 00:00 to 24:00, so that clock changes never hide or repeat an hour.</p>
          </section>
          <TrialReport trial={data.trial} live={s.origin === 'live'} />
          <section aria-labelledby="inc-h">
            <h2 id="inc-h">Incidents</h2>
            {data.incidents.length === 0 ? <p>No incident has been recorded.</p> : (
              <div className="scroll" tabIndex={0} role="group" aria-labelledby="inc-h">
                <table className="plain"><thead><tr><th scope="col">Problem</th><th scope="col">Opened</th><th scope="col">Resolved</th><th scope="col">Detail</th></tr></thead>
                  <tbody>{data.incidents.map((i) => <tr key={i.code + i.opened_at}><th scope="row">{i.code.replaceAll('_', ' ')}</th><td>{at(i.opened_at)}</td><td>{i.resolved_at ? at(i.resolved_at) : <strong>Open</strong>}</td><td>{i.detail}</td></tr>)}</tbody></table>
              </div>
            )}
          </section>
          <section aria-labelledby="pub-h">
            <h2 id="pub-h">Publications</h2>
            {data.publications.length === 0 ? <p>Nothing has been published yet.</p> : (
              <div className="scroll tall" tabIndex={0} role="group" aria-labelledby="pub-h">
                <table className="plain"><thead><tr><th scope="col">Finished</th><th scope="col">Result</th><th scope="col">Took</th><th scope="col">Covers slots up to</th><th scope="col">Detail</th></tr></thead>
                  <tbody>{data.publications.map((p) => <tr key={p.finished_at}><td>{at(p.finished_at)}</td><td>{p.status.replace('_', ' ')}</td><td>{p.seconds} s</td><td>{p.as_of_slot && at(p.as_of_slot)}</td><td>{p.detail}</td></tr>)}</tbody></table>
              </div>
            )}
          </section>
          <section aria-labelledby="led-h">
            <h2 id="led-h">Slot ledger</h2>
            <p className="fine">The last {Math.min(400, data.slots.length)} slots. Median delay after the slot starts: {seconds(s.delay_p50_s)}; 95th percentile: {seconds(s.delay_p95_s)}.</p>
            <div className="scroll tall" tabIndex={0} role="group" aria-labelledby="led-h">
              <table className="plain"><thead><tr><th scope="col">Slot</th><th scope="col">Result</th><th scope="col">Used capture</th><th scope="col">Cloud</th><th scope="col">Laptop</th><th scope="col">Delay</th><th scope="col">Stations</th><th scope="col">Rejected</th><th scope="col">Last problem</th><th scope="col">Payload SHA-256</th></tr></thead>
                <tbody>{data.slots.slice(-400).reverse().map((x) => <tr key={x.slot}><td>{at(x.slot)}</td><td>{x.status}{x.partial ? ', partial' : ''}</td><td>{x.collector && (x.collector === 'cloud' ? 'cloud' : 'laptop')}</td><td>{x.cloud?.replace('_', ' ')}</td><td>{x.laptop}</td><td>{x.delay_s !== null && seconds(x.delay_s)}</td><td>{x.rows_total}</td><td>{x.rows_rejected}</td><td>{x.reason?.replaceAll('_', ' ')}</td><td><code>{x.sha}</code></td></tr>)}</tbody></table>
            </div>
          </section>
        </>
      ) : <p role="status">{error ? 'The details could not be loaded. The page tries again every minute.' : 'Loading…'}</p>}
    </div>
  );
}

/** Pads a day to its 96 slots, so every row has the same scale and a day in progress looks unfinished. */
function fill(d: string, slots: Slot[]): Slot[] {
  const have = new Map(slots.map((s) => [Date.parse(s.slot), s]));
  const blank = { cloud: null, laptop: null, status: 'pending', collector: null, attempts: 0, reason: null, delay_s: null, latency_ms: null, rows_total: null, rows_rejected: null, partial: false, sha: null } as const;
  return Array.from({ length: 96 }, (_, i) => Date.parse(`${d}T00:00:00Z`) + i * 900_000).map((t) => have.get(t) ?? { ...blank, slot: new Date(t).toISOString() });
}

const seconds = (x: number | null) => (x === null ? 'none' : x < 120 ? `${x.toFixed(0)} s` : `${(x / 60).toFixed(0)} min`);

function Who({ c, name, last, now, tells }: { c?: Collector; name: string; last: string | null; now: string; tells: string }) {
  if (!c) return <tr><th scope="row">{name}</th><td>Unknown</td><td /><td /><td>{tells}. None of its files has reached this computer yet.</td></tr>;
  return <tr><th scope="row">{name}</th><td>{pct(c.captured, c.known)}</td><td>{n(c.captured)} of {n(c.known)} since {at(c.active_from)}</td><td>{ago(last, now)}</td><td>{tells}</td></tr>;
}

const CHECKS: Record<string, [string, (x: number) => string]> = {
  coverage_percent_min: ['Slots captured, if all open ones succeed', (x) => `${x}%`],
  longest_gap_slots_max: ['Longest run of lost slots', String],
  delay_p95_seconds_max: ['Delay after the slot starts, 95th percentile', (x) => seconds(x)],
  runtime_minutes_per_day_max: ['Google run time per day', (x) => `${x} min`],
  metadata_slots_lost_max: ['Six-hourly station lists lost', String],
  partial_payloads_max: ['Captures with under 90% of the stations', String],
  double_captures_max: ['Slots captured twice by the cloud', String],
  integrity_errors_max: ['Damaged or unreadable files', String],
};

export function TrialReport({ trial, live }: { trial: CollectionReply['trial']; live: boolean }) {
  return (
    <section aria-labelledby="trial-h">
      <h2 id="trial-h">48-hour trial of the cloud collector{trial && 'number' in trial && trial.number! > 1 && `, number ${trial.number}`}</h2>
      {!live ? <p>The demo has no trial.</p> : !trial ? <p>Not started. The limits are fixed when it starts, and its report appears here.</p> : 'error' in trial ? <p>The stored report cannot be read, so nothing is claimed about the trial. The next sync writes it again.</p> : (
        <>
          <p>
            <strong className={`verdict ${trial.verdict}`}>{{ PASS: 'Passed', FAIL: 'Failed', INCONCLUSIVE: 'Not proven', PENDING: 'Still running' }[trial.verdict]}</strong>{' '}
            {at(trial.start)} to {at(trial.end)}. {trial.slots.captured} slots captured, {trial.slots.lost} lost, {trial.slots.still_open} still open. Measured {at(trial.measured_at)}.
            {trial.verdict === 'INCONCLUSIVE' && ' No limit is broken, but evidence is missing, so the trial has not passed.'}{!!trial.waiting_for?.length && ` Not final. Still open: ${trial.waiting_for.join('; ')}.`}
          </p>
          <div className="scroll" tabIndex={0} role="group" aria-labelledby="trial-h">
            <table className="plain"><thead><tr><th scope="col">Measure</th><th scope="col">Limit</th><th scope="col">Measured</th><th scope="col">Within limit</th></tr></thead>
              <tbody>{Object.entries(trial.checks).map(([k, c]) => {
                const [name, show] = CHECKS[k] ?? [k, String];
                return <tr key={k}><th scope="row">{name}</th><td>{k.endsWith('_min') ? 'at least' : 'at most'} {show(c.limit)}</td><td>{c.measured === null ? 'nothing yet' : show(c.measured)}</td><td>{c.measured !== null && !(c.within ?? c.met) ? <strong>No</strong> : c.unknown ? `Unknown: ${c.unknown}` : c.met ? 'Yes' : <strong>No</strong>}</td></tr>;
              })}</tbody></table>
          </div>
        </>
      )}
    </section>
  );
}
