import { useDeferredValue, useMemo, useState } from 'react';
import { type Hour, type Period, type Problem, type StateReply, type Station, type StationsReply, useApi } from '../src/api';
import { at, n, pct, PERIODS, PROBLEMS } from '../src/format';
import { Hours } from './Hours';
import { Freshness } from './Rail';
import { StationDetail } from './StationDetail';
import { StationMap } from './StationMap';

const RULE = 'at least 24 usable checks on 3 or more days, covering 70% of the period';
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

interface Props { reply: StateReply; params: URLSearchParams; set: (c: Record<string, string | null>) => void }

export function Stations({ reply, params, set }: Props) {
  const { state } = reply;
  const problem: Problem = params.get('problem') === 'docks' ? 'docks' : 'bikes';
  const asked = params.get('when') as Period | null;
  // On the first days no commute has happened yet, so open on a period that has something to show.
  const first = useApi<StationsReply>(state.published_up_to ? '/api/stations?period=commute' : null, state.publication_id);
  const fallback: Period = first.data && !first.data.network ? 'all' : 'commute';
  const period = asked && asked in PERIODS ? asked : fallback;
  const { data, error } = useApi<StationsReply>(state.published_up_to ? `/api/stations?period=${period}` : null, state.publication_id);
  const hours = useApi<{ hours: Hour[] }>(state.published_up_to ? '/api/hours' : null, state.publication_id);
  const [find, setFind] = useState('');
  const wanted = useDeferredValue(find);
  const shown = useMemo(() => {
    const q = plain(wanted.trim());
    return (data?.stations ?? []).filter((s) => !q || plain(s.name).includes(q) || s.code?.includes(q));
  }, [data, wanted]);

  if (!state.published_up_to) {
    return (
      <section className="empty">
        <h1>No results yet</h1>
        <p>{state.captured} of {state.expected} expected captures are in. The first results appear after the next hourly build, or now if you run:</p>
        <pre><code>.\scripts\stack.ps1 sync</code></pre>
      </section>
    );
  }
  const ranked = shown.filter((s) => s[problem].ranked).sort((a, b) => b[problem].hits / b[problem].checks - a[problem].hits / a[problem].checks || b[problem].hits - a[problem].hits || a.id.localeCompare(b.id));
  const all = data?.stations ?? [];
  const selected = all.find((s) => s.id === params.get('station')) ?? ranked[0] ?? shown.find((s) => s[problem].hits) ?? shown.find((s) => s[problem].checks) ?? all[0];
  const net = data?.network;
  const [hits, checks] = net ? (problem === 'bikes' ? [net.pickup_empty, net.pickup_eligible] : [net.return_full, net.return_eligible]) : [0, 0];
  const pick = (id: string) => set({ station: id });

  return (
    <div className={`problem-${problem}`}>
      <section className="question">
        <h1>
          Where do stations have{' '}
          <Choice label="Problem" value={problem} onChange={(v) => set({ problem: v })} options={Object.entries(PROBLEMS).map(([k, v]) => [k, v.ask])} />{' '}
          <Choice label="Period" value={period} onChange={(v) => set({ when: v })} options={Object.entries(PERIODS).map(([k, v]) => [k, v.ask])} />?
        </h1>
        <div className="answer-row">
        <div className="answer" aria-live="polite">
          {error ? <p>These figures could not be loaded. The page tries again when new results are published.</p> : !data ? <p>Loading…</p> : !net ? (
            <p>No such period has passed since collection began on {at(state.first_slot)}. Choose another one above.</p>
          ) : (
            <p>
              <strong>{pct(hits, checks)}</strong> of {n(checks)} usable station checks {PROBLEMS[problem].found}.
              {' '}{pct(net.fresh_station_coverage ?? 0, 1)} of the {n(net.expected_station_slots)} checks due could be used.
            </p>
          )}
          <p className="fine">
            {PERIODS[period].meaning}
            {state.origin === 'live' && ' Collection began in the Christmas holidays, which do not represent ordinary travel.'}
          </p>
        </div>
        <Freshness reply={reply} />
        </div>
      </section>

      {net && (
        <>
          <div className="work">
            <StationMap stations={shown} problem={problem} selected={selected} onSelect={pick} />
            <List shown={shown} ranked={ranked} total={all.length} problem={problem} selected={selected?.id} onSelect={pick} find={find} setFind={setFind} />
          </div>
          {selected && <StationDetail station={selected} problem={problem} version={state.publication_id} />}
        </>
      )}
      {hours.data && <Hours hours={hours.data.hours} problem={problem} />}
    </div>
  );
}

function Choice({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <span className="choice">
      <select aria-label={label} name={label.toLowerCase()} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([k, text]) => <option key={k} value={k}>{text}</option>)}
      </select>
    </span>
  );
}

interface ListProps { shown: Station[]; ranked: Station[]; total: number; problem: Problem; selected?: string; onSelect: (id: string) => void; find: string; setFind: (s: string) => void }

export function List({ shown, ranked, total, problem, selected, onSelect, find, setFind }: ListProps) {
  const [limit, setLimit] = useState(50);
  const isRanking = ranked.length > 0;
  const observed = shown.filter((s) => s[problem].checks > 0);
  const rows = isRanking ? ranked : find ? observed : observed.filter((s) => s[problem].hits > 0);
  return (
    <section className="list" aria-labelledby="list-h">
      <div className="list-head">
        <h2 id="list-h">{isRanking ? 'Most affected stations' : 'Affected at least once'}</h2>
        <input type="search" name="station" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a station" aria-label="Find a station by name or number" />
      </div>
      <p className="fine">
        {isRanking ? <>{n(ranked.length)} of {n(total)} stations have enough data to rank: {RULE}.</> : <>{find ? 'Every match' : `${n(rows.length)} of ${n(observed.length)} stations with a usable check`}, in alphabetical order. This is not a ranking: that takes {RULE}.</>}
      </p>
      {rows.length === 0 ? <p>{find ? `No station matches “${find}”.` : `No station ${PROBLEMS[problem].found} in this period.`}</p> : (
        <ol className={isRanking ? 'rows ranked' : 'rows'}>
          {rows.slice(0, limit).map((s) => {
            const side = s[problem];
            return (
              <li key={s.id}>
                <button type="button" aria-pressed={s.id === selected} onClick={() => onSelect(s.id)}>
                  <span className="name">{s.name}</span>
                  <span className="rate">{pct(side.hits, side.checks)}</span>
                  <span className="bar" aria-hidden="true">{side.hits > 0 && <i style={{ width: `${(100 * side.hits) / side.checks}%` }} />}</span>
                  <span className="proof">{side.hits} of {side.checks} checks, {side.hit_days} of {side.days} days</span>
                </button>
              </li>
            );
          })}
          {rows.length > limit && <li><button type="button" className="more" onClick={() => setLimit(limit + 200)}>Show more of the remaining {n(rows.length - limit)}</button></li>}
        </ol>
      )}
    </section>
  );
}
