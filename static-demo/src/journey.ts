import type { ReplaySlot, Slot, State } from './api';

export const STAGES = ['feed', 'cloud', 'laptop', 'archive', 'airflow', 'postgres', 'dbt', 'published', 'dashboard'] as const;
export type Stage = (typeof STAGES)[number];
/** passed: evidence that it got here. stopped: it failed here. waiting: may still come. idle: no record that it got here. unseen: this page cannot know. */
export type Reach = 'passed' | 'stopped' | 'waiting' | 'idle' | 'unseen';

const BY: Record<string, Reach> = { captured: 'passed', frozen: 'passed', stale: 'passed', failed: 'stopped', missed: 'idle', pending: 'waiting', awaiting_sync: 'waiting' };

/** How far one 15-minute slot really got. Only database evidence counts, never an assumption that a service is up. */
export function journey(slot: Slot | ReplaySlot | undefined, state: Pick<State, 'published_up_to'>): Record<Stage, Reach> {
  const stored = !!slot?.sha, old = !stored && slot?.status === 'stale'; // an answer refused as too old is archived all the same, but goes no further
  // Rows in the published tables are the proof. A file that arrived after the last build has none yet.
  const shown = stored && ('stations' in slot! ? slot.stations > 0 : !!state.published_up_to && Date.parse(slot!.slot) <= Date.parse(state.published_up_to));
  return {
    feed: !slot || slot.status === 'missed' ? 'idle' : slot.status === 'pending' ? 'waiting' : slot.status === 'failed' ? 'stopped' : 'passed',
    cloud: slot?.cloud ? BY[slot.cloud]! : 'unseen',
    laptop: slot?.laptop ? BY[slot.laptop]! : 'idle',
    archive: stored || old ? 'passed' : 'idle',
    airflow: 'unseen',
    postgres: stored ? 'passed' : old ? 'stopped' : 'idle',
    dbt: shown ? 'passed' : stored ? 'waiting' : 'idle',
    published: shown ? 'passed' : stored ? 'waiting' : 'idle',
    dashboard: shown ? 'passed' : 'idle',
  };
}
/** The last stage with evidence, where the marker stands. */
export const reached = (j: Record<Stage, Reach>): Stage => STAGES.findLast((s) => j[s] === 'passed') ?? 'feed';
/** Requests that brought nothing new. The second collector's good copy of the same slot is not one of them. */
export const wasted = (slot: Slot) => Math.max(0, slot.attempts - Math.max(slot.sha ? 1 : 0, [slot.cloud, slot.laptop].filter((x) => x === 'captured').length));
