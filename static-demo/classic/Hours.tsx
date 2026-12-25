import type { Hour, Problem } from '../src/api';
import { byDay, day, n, pct, PROBLEMS } from '../src/format';

/** A real table with coloured cells: the figures are readable without colour, hover or a separate view. */
export function Hours({ hours, problem }: { hours: Hour[]; problem: Problem }) {
  const days = byDay(hours, problem).reverse();
  const top = Math.max(0.05, ...days.flatMap((d) => d.cells.map((c) => (c?.checks ? c.hits / c.checks : 0))));
  return (
    <section className="hours" aria-labelledby="hours-h">
      <h2 id="hours-h">Hour by hour, all stations</h2>
      <p className="fine">Percent of usable checks that {PROBLEMS[problem].found}. A cross marks an hour that was due but has no usable capture.</p>
      <div className="scroll" tabIndex={0} role="group" aria-labelledby="hours-h">
        <table>
          <thead><tr><th scope="col">Day</th>{Array.from({ length: 24 }, (_, h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.day}>
                <th scope="row">{day(`${d.day}T12:00:00Z`)}</th>
                {d.cells.map((c, h) => {
                  if (!c) return <td key={h} />;
                  if (!c.checks) return <td key={h} className="gap" title={`${c.expected} captures due, none usable`}><span aria-hidden="true">×</span><span className="sr">no usable capture</span></td>;
                  const share = c.hits / c.checks;
                  return <td key={h} className={`h${c.hits ? Math.min(5, 1 + Math.floor((share / top) * 4.999)) : 0}`} title={`${pct(c.hits, c.checks)}: ${n(c.hits)} of ${n(c.checks)} checks. ${c.fresh} of ${c.expected} captures usable.`}>{(100 * share).toFixed(share < 0.0995 ? 1 : 0)}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
