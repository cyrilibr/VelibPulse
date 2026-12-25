import type { Slot, State, StateReply } from '../src/api';
import { ago, at, clock, day } from '../src/format';

type Look = 'ok' | 'stale' | 'lost' | 'idle' | 'wait' | 'none';
const WORDS: Record<Look, string> = {
  ok: 'captured', stale: 'source data too old', lost: 'lost', idle: 'not captured', wait: 'not here yet', none: 'not due',
};

const own = (r: Slot['cloud']): Look =>
  r === null ? 'none' : r === 'captured' ? 'ok' : r === 'stale' || r === 'frozen' ? 'stale' : r === 'awaiting_sync' || r === 'pending' ? 'wait' : 'idle';

function result(s: Slot, { published_up_to: publishedUpTo, now }: State): Look {
  if (Date.parse(s.slot) > Date.parse(now)) return 'none';
  if (s.status === 'pending' || s.cloud === 'awaiting_sync' && s.status !== 'captured') return 'wait';
  if (s.status === 'missed' || s.status === 'failed') return 'lost';
  if (s.status === 'stale' || s.status === 'frozen') return 'stale';
  return publishedUpTo && Date.parse(s.slot) <= Date.parse(publishedUpTo) ? 'ok' : 'wait';
}

/** One mark per 15-minute slot, drawn like a row of docks: filled if a capture is there. */
export function Rail({ slots, state, label, ticks = true }: { slots: Slot[]; state: State; label?: string; ticks?: boolean }) {
  const rows: [string, Look[]][] = [
    ['Cloud', slots.map((s) => own(s.cloud))],
    ['Laptop', slots.map((s) => own(s.laptop))],
    ['Results', slots.map((s) => result(s, state))],
  ];
  const columns = { gridTemplateColumns: `repeat(${Math.max(slots.length, 96)}, minmax(0, 1fr))` };
  const offset = Math.max(0, 96 - slots.length) + 1; // a first, short day ends at the right edge, like any other
  const summary = rows.map(([name, looks]) => `${name}: ${looks.filter((x) => x === 'ok').length} of ${looks.length}`).join('. ');
  return (
    <div className="rail" role="img" aria-label={`${label ?? 'Last 24 hours'}, 15-minute slots. ${summary}.`}>
      {rows.map(([name, looks]) => (
        <div className="rail-row" key={name}>
          <span className="rail-name">{name}</span>
          <span className="rail-slots" style={columns}>
            {looks.map((look, i) => {
              const s = slots[i]!;
              return <i key={s.slot} className={`slot ${look}`} style={{ '--i': i, gridColumn: i + offset } as React.CSSProperties} title={`${day(s.slot)}, ${clock(s.slot)}. ${name}: ${name === 'Results' && look === 'ok' ? 'included' : WORDS[look]}`} />;
            })}
          </span>
        </div>
      ))}
      {ticks && (
        <div className="rail-row rail-ticks">
          <span className="rail-name" />
          <span className="rail-slots" style={columns}>
            {slots.map((s, i) => (/^(00|03|06|09|12|15|18|21):00$/.test(clock(s.slot)) ? <span key={s.slot} style={{ gridColumn: i + offset, translate: i + offset > 84 ? '-100%' : undefined }}>{clock(s.slot)}</span> : null))}
          </span>
        </div>
      )}
    </div>
  );
}

/** Three different ages that are easy to confuse, in words and as the last day of slots. */
export function Freshness({ reply: { state: s, slots, collectors } }: { reply: StateReply }) {
  const cloud = collectors.some((c) => c.collector === 'cloud');
  return (
    <div className="freshness">
      <Rail slots={slots} state={s} />
      <p className="fine">
        Last 24 hours in 15-minute slots. Results include slots up to {at(s.published_up_to)}.{' '}
        {cloud ? <>The cloud last captured {ago(s.last_cloud_capture, s.now)}, the laptop {ago(s.last_local_capture, s.now)}.</> : <>The laptop last captured {ago(s.last_local_capture, s.now)}. No cloud file has reached this computer, so the state of the cloud collector is unknown here.</>}
      </p>
    </div>
  );
}

export function RailLegend() {
  const items: [Look, string][] = [['ok', 'Captured, or included in the results'], ['idle', 'This collector did not capture it'], ['lost', 'Lost: neither collector has it'], ['stale', 'Source data too old or unchanged'], ['wait', 'Not here yet']];
  return <ul className="legend">{items.map(([look, text]) => <li key={look}><i className={`slot ${look}`} />{text}</li>)}</ul>;
}
