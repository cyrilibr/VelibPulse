import type { Problem, ReplaySlot, StationRow } from './api';

/** What one station was at one moment. Six different statements that must never be merged. */
export type Kind = 'available' | 'empty' | 'full' | 'closed' | 'stale' | 'missing';
export interface Moment { kind: Kind; bikes: number | null; docks: number | null; mechanical: number | null; ebike: number | null }

export const NOTHING: Moment = { kind: 'missing', bikes: null, docks: null, mechanical: null, ebike: null };
/** The row is there, but the publication does not say whether the station took bikes back. */
export const UNSAID: Moment = { ...NOTHING };

/** Reads one published row. No row means nothing is known, which is never the same as zero. */
export function moment(row: Omit<StationRow, 'id'> | undefined, problem: Problem): Moment {
  if (!row || row.bikes === null || row.docks === null || row.state === 'missing') return NOTHING;
  const { bikes, docks, mechanical, ebike, state } = row;
  const open = problem === 'docks' ? row.accepts_returns : state === 'valid' || state === 'not_returning';
  if (open === null && state !== 'stale') return UNSAID;
  const kind: Kind =
    state === 'stale' ? 'stale'
    : !open ? 'closed'
    : problem === 'bikes' ? (bikes === 0 ? 'empty' : docks === 0 ? 'full' : 'available')
    : docks === 0 ? 'full' : bikes === 0 ? 'empty' : 'available';
  return { kind, bikes, docks, mechanical, ebike };
}

/** Counts towards the rate: fresh, in service, and offering what is asked for. */
export const isCheck = (m: Moment) => m.kind === 'available' || m.kind === 'empty' || m.kind === 'full';
export const isHit = (m: Moment, problem: Problem) => m.kind === (problem === 'bikes' ? 'empty' : 'full');

export interface Tally { hits: number; checks: number; captures: number; slots: number }
/** Two denominators that must stay apart: checks that count, and captures out of slots due. */
export function tally(moments: Moment[], slots: Pick<ReplaySlot, 'status'>[], problem: Problem): Tally {
  return {
    hits: moments.filter((m) => isHit(m, problem)).length,
    checks: moments.filter(isCheck).length,
    captures: slots.filter((s) => s.status === 'captured').length,
    slots: slots.length,
  };
}

export interface Words { title: string; why: string; counts: string }
/** The same sentence everywhere: in the panel, on the timeline and in the evidence. */
export function explain(m: Moment, slot: (Pick<ReplaySlot, 'status'> & { stations?: number }) | undefined, problem: Problem): Words {
  const lack = problem === 'bikes' ? 'no bike' : 'no free dock';
  const name = problem === 'bikes' ? 'pickup' : 'return';
  if (isHit(m, problem)) return { title: problem === 'bikes' ? 'No bike to rent' : 'No free dock', why: `The station was open, its data was fresh, and the feed counted ${lack === 'no bike' ? 'zero bikes' : 'zero free docks'}.`, counts: `Counts as a ${name} stockout: one more in both the hits and the checks.` };
  if (isCheck(m)) return { title: problem === 'bikes' ? 'Bikes available' : 'Docks free', why: 'The station was open and its data was fresh.', counts: `Counts as a usable check without a ${name} stockout.` };
  if (m.kind === 'closed') return { title: 'Closed', why: `The feed marked the station as out of service for ${problem === 'bikes' ? 'rentals' : 'returns'}, so its counts say nothing about service.`, counts: 'Captured, but left out of the rate.' };
  if (m.kind === 'stale') return { title: 'Data too old', why: slot?.status === 'frozen' ? 'The feed repeated its previous answer unchanged, so nothing new was learned.' : 'The station had not reported for more than 90 minutes.', counts: 'Captured, but left out of the rate.' };
  if (m === UNSAID) return { title: 'Unknown', why: 'The station was not renting, and this older publication does not say whether it took bikes back.', counts: 'Left out here. The published rates do count it correctly.' };
  if (slot?.status === 'captured' && slot.stations === 0) return { title: 'Not published yet', why: 'The capture has arrived, but the tables shown here were built before it.', counts: 'It joins the rates with the next publication.' };
  if (!slot || slot.status === 'captured') return { title: 'Not in the capture', why: 'The feed was captured, but it held no usable row for this station.', counts: 'Lowers coverage. Never counted as zero.' };
  // The words fit the slot, not the station: see `hasRows` for the two meanings of stale.
  const cause = { missed: 'No capture of these 15 minutes has reached this database', failed: 'Every request to the feed failed', stale: 'The feed only returned old data', frozen: 'The feed repeated its previous answer', pending: 'These 15 minutes are not over', captured: '' }[slot.status];
  return { title: 'Unknown', why: `${cause}. The station may have had ${problem === 'bikes' ? 'bikes' : 'free docks'} or not, and no older value is shown in its place.`, counts: 'Lowers coverage. Never counted as zero.' };
}

/** Index of the nearest moment that passes, looking both ways and preferring the earlier one. -1 if none. */
export function nearest(count: number, from: number, test: (i: number) => boolean): number {
  for (let d = 1; d < count; d++) {
    if (from - d >= 0 && test(from - d)) return from - d;
    if (from + d < count && test(from + d)) return from + d;
  }
  return -1;
}
