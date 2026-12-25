# Data contract

What the pipeline accepts, how it treats time, and what each table holds. The code is `src/velibpulse/contract.py`; the tests are `tests/test_contract.py`.

## What the source really sends

Observed on 24 December 2026, starting 21:57 UTC. Receipts are in `docs/research.md`.

| Topic | Observation | Consequence |
|---|---|---|
| Version | No version key. The catalogue says GBFS 1.0. | A provider adapter, not a generic GBFS parser |
| Publisher time | Top-level `lastUpdatedOther`, epoch seconds. Not the standard `last_updated`. | Either name is accepted. Two different values are an error. |
| TTL | 3600 s declared. The catalogue promises a refresh every minute. | See "Freshness" |
| Counts | Sent twice, in snake_case and camelCase | If the two differ, the row is rejected |
| Bike types | A list of two one-key objects. Sometimes `[{}, {}]`. | Empty means unknown, never zero |
| `stationCode` | Sometimes null for every station | Kept as null. `station_id` is the key. |
| Flags | Integers 0 or 1 | Anything else rejects the row |
| `last_reported` | **Frozen for up to an hour while counts keep changing** | Not used to judge whether counts are current |

## Freshness

This rule was fixed before any stockout result was viewed.

The usual GBFS check compares `last_reported` with the clock. On this feed that check is wrong. Two captures 61 seconds apart showed different counts at 36 stations, and all 36 kept the same `last_reported`. The newest report stayed at 21:58 for a long run of captures. A one-hour limit would have discarded valid counts just before each refresh.

| Level | Rule | Reason |
|---|---|---|
| Feed | Publisher time at most 15 minutes before the request | One slot. An older payload cannot describe the slot. |
| Feed | Counts and flags must differ from the previous accepted capture, otherwise the slot is `frozen` | A recent publisher stamp alone proves nothing |
| Station | `last_reported` at most 90 minutes before the request | 60 minutes of source caching plus 30 minutes for normal reporting. It finds dead stations, not late counts. |

Remaining uncertainty: the feed offers no independent proof of how old the counts are. They change every minute, which rules out an hourly snapshot but not a constant short delay. A single station whose counts freeze for less than 90 minutes is not detected.

## The seven times

| Time | Field | Meaning |
|---|---|---|
| Slot | `slot` | The scheduled UTC quarter hour |
| Request | `requested_at` | When the request really started. A capture belongs to the slot that contains this instant. |
| Receipt | `received_at` | When the last byte arrived. Metadata counts as known from here. |
| Publisher | `published_at` | The feed's own stamp |
| Station report | `last_reported` | The station's stamp, with the caveat above |
| Load | `loaded_at` | When the row reached PostgreSQL |
| Publication | `ops.publication.finished_at` | When readers could first see it |

A missed slot stays missed. If a run arrives late, the command refuses to fetch for the old slot, and a database constraint rejects any capture whose request time lies outside its slot.

All storage is UTC `timestamptz`. Paris time appears only in `dim_slot` and the interface. The interface uses Paris days. The slot-by-slot record of the earlier dashboard (`/classic/`) uses UTC days and says so. UTC slots neither repeat nor vanish when the clocks change.

## Row rules

A rejected row goes to `raw.rejected_row` with its reasons and original JSON.

| Condition | Result |
|---|---|
| Count missing or null, negative, not an integer, or conflicting aliases | Reject |
| Flag not 0 or 1 | Reject |
| `last_reported` missing, before 2018, or more than 5 minutes ahead (this also catches milliseconds) | Reject |
| Station ID missing, zero or padded | Reject |
| Same ID twice, identical rows | Keep one, reject the copy |
| Same ID twice, different rows | Reject all of them. There is no basis for choosing. |
| Type breakdown unusable | Keep the row, types unknown |
| Bikes plus docks differs from capacity | Keep. 767 of 1,526 stations differed in the first capture, so this is normal. |
| Capacity 0 | Keep and flag |
| Coordinates outside 48.0–49.5 N, 1.5–3.5 E | Reject the metadata row |

A payload is refused as a whole if it is not JSON, has no publisher time, has no stations, or has no valid row. Its bytes are still archived.

## Slot states

`ops.capture_ledger` generates every expected slot from the recorded start of collection. It does not depend on what ran.

| State | Meaning | Usable |
|---|---|---|
| `captured` | Accepted, and counts changed | Yes |
| `frozen` | Accepted, but nothing changed since the last capture | No |
| `stale` | Only old payloads were received | No |
| `failed` | Attempts were made, none accepted | No |
| `missed` | No attempt, for example because the host was off | No |
| `pending` | The slot is still open. Not counted. | |

### By collector

`ops.collector_ledger` holds the same slots once per collector, from the first full slot after each one started.

| State | Meaning |
|---|---|
| `captured` | This collector has a usable capture, whether or not it is the one used |
| `awaiting_sync` | Cloud only: no file here yet, and no newer cloud file either |
| `stale`, `failed`, `missed`, `pending` | As above, for this collector alone |

`awaiting_sync` exists only here. In the combined ledger such a slot counts as missed until the file arrives, so published coverage can rise later but is never overstated.

## Two collectors

| Topic | Rule |
|---|---|
| Identity | `raw.manifest.collector` is `local` or `cloud`. A cloud row must have a receipt in `provenance`; the database enforces it. |
| Times | The cloud's own request and receipt times are kept. The import time never replaces them. |
| Bytes | Stored exactly as received. The hash is computed at Google, checked on import and checked again by `verify`. |
| Same slot twice | One accepted capture. The other is archived as `superseded` and never enters the facts. |
| Arrival order | Does not matter. A late file replaces its whole slot in the facts, like any late capture. |

## Tables

| Table | Grain | Key |
|---|---|---|
| `raw.manifest` | One attempt | `attempt_id`; unique accepted `(endpoint, slot)` |
| `raw.station_status` | Capture × station | `(capture_id, station_id)` |
| `raw.station_information` | Capture × station | `(capture_id, station_id)` |
| `raw.rejected_row` | Capture × position in the payload | `(capture_id, position)` |
| `wh.dim_station_history` | Station × unbroken run of identical metadata | `station_version_id` |
| `wh.dim_slot` | Closed status slot | `slot` |
| `wh.fct_station_observations` | Slot × station | `(slot, station_id)`, unique index |
| `published.mart_station_reliability` | Station × period | `(station_id, period)` |
| `published.mart_network_overview` | Period | `period` |
| `published.mart_network_hourly` | UTC hour | `hour_utc` |
| `published.mart_station_trend` | Station × slot, last 7 days. `state` names one reason, `accepts_returns` is true, false or null for unknown. | `(station_id, slot)` |
| `published.mart_pipeline_health` | Endpoint × UTC day | `(endpoint, day_utc)` |

History joins use the metadata known at the time of the observation. Observations made before the first metadata capture have no version, and a later capacity change never alters earlier rows.

### The column `accepts_returns` (25 December 2026)

`state` can name only one reason, so a station that neither rents nor returns reads `not_renting`, and so did one that only takes bikes back. Free docks over time therefore left such stations out. The published rates were never affected: they use `return_eligible` in the facts.

| Question | Answer |
|---|---|
| Was it always known? | Yes. The feed sent the flag in all 9,156 live rows, a row without it is rejected, and `raw.station_status` does not allow null. Nothing had to be guessed. |
| Did a live figure change? | No. In every live row both flags are equal. |
| Migration | None by hand. The mart is rebuilt at each publication, in a private schema, and swapped in after all tests pass. No raw table and no fact changed. |
| Rehearsal | On a copy of the live database, old and new model gave the same content in all other columns and marts. |
| Older publications | `rollback` can bring back one without the column. The server then answers where the state leaves no doubt, and says "unknown" for `not_renting`. |

## Replay and late data

The archive is the source of truth and the database can be rebuilt from it. Loading reads files only. The fact table replaces whole slots, and three things mark a slot as changed: a new capture for it, a new capture for the slot before it (which can change `frozen`), and metadata that arrives late. The replay test loads half the captures in random order, builds, loads the rest, builds again, and compares the result with a clean rebuild.

## Retention

Nothing is deleted automatically. Capture stops when the archive passes 5 GB or free disk falls below 10 GB, and an incident opens.
