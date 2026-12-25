# Paris in Motion: the interface

Second version, 25 December 2026. An independent AI audit found defects in the initial `0.1.0` release; they were corrected in `0.2.0rc2`, which passed independent AI software re-audit (`ACCEPTED` on 25 December 2026). The look has not changed.

**[Phase II](design-phase-2.md)** holds the audit, the studies, the measurements and the open weaknesses of this version. Pictures and a 54-second recording, silent, all from the synthetic city. Pictures and test output of the first version stay in `design/final` and `evidence/2026-12-25-audited/frontend`.

## What it does

The map on the cover is the atlas. The cover opens on the worst moment of the timeline. Entering the atlas lays the camera flat, so the ground rises over the title; no new page loads. **Then and now** puts two captures on that one map, divided by a line you can drag. Selecting a station turns the citywide timeline into that station's own history at the same moment. From there you can go to an observed zero and to a missing capture, and see side by side why they are different.

| View | Question it answers |
|---|---|
| Cover | How often is there no bike or no dock, and when was it worst? |
| Atlas | Which stations have no bike, or no free dock, at this moment? |
| Then and now | Which stations ran out, which recovered, and which cannot be compared? |
| Station | What exactly was observed here, and which file proves it? |
| Timeline (every view) | How did the city or the station get there? |
| Patterns | How often does it happen, by hour, station and bike type? |
| Pipeline | How did this capture reach the page, and what was lost on the way? |

## Research for the first version, and what it changed

The research for Phase II is in its working notes.

All 13 references named in the brief were read for this work.

| Source | What I took from it | Effect here |
|---|---|---|
| [MapLibre GL JS](https://maplibre.org/projects/gl-js/) | Building extrusions and custom sources are built in | One map engine for landing and atlas |
| [Large data](https://maplibre.org/maplibre-gl-js/docs/guides/large-data/) | Overlapping icons are cheap; collision checks and big sources are not | Stations are one symbol layer. 1,526 points need no clustering library. |
| [3D buildings](https://maplibre.org/maplibre-gl-js/docs/examples/display-buildings-in-3d/) | Heights come from the map data | Real buildings on the landing page. The atlas starts flat, because height hides stations. |
| [Fly to](https://maplibre.org/maplibre-gl-js/docs/examples/fly-to-a-location/) | Camera moves can be marked as not essential | Any touch cancels a move. Reduced motion skips it. |
| [OpenFreeMap](https://openfreemap.org/) | Free, no key, no guarantee | Used only if the local map file is missing |
| [Protomaps extracts](https://docs.protomaps.com/basemaps/downloads), [assets](https://docs.protomaps.com/basemaps/maplibre) | One region can be cut from a daily build | Paris is a 28.7 MB file on disk. The demo runs with no internet. |
| [deck.gl](https://deck.gl/docs/developer-guide/base-maps/using-with-maplibre) | Worth it for layers MapLibre lacks | Not added. Nothing here needs it. |
| [Kepler.gl playback](https://docs.kepler.gl/docs/user-guides/h-playback) | A time window that slides across the data | Rejected the sliding window: it blends moments. One 15-minute capture is shown at a time. |
| [Google demo key](https://developers.google.com/maps/demo-key) | Needs a key, for prototypes only | Not used |
| [Motion accessibility](https://motion.dev/docs/react-accessibility) | Reduced motion can be set once for the whole tree | One setting covers page and camera, with a switch in the map options |
| [Web Vitals](https://web.dev/articles/vitals) | They are defined on real visitors | Numbers below are called laboratory numbers |
| [Playwright snapshots](https://playwright.dev/docs/test-snapshots) | Only comparable on the same machine | Reference pictures cover the two views without a map |

The Inspo archive was searched once for editorial landing pages and once for observability tools. Little was useful. What stayed is the habit of leading with one question instead of a row of figures.

## The first two directions

Both were built with the same data and the same path from landing to station: `/demo/prototypes/?direction=a` and `=b`. The three studies of Phase II followed. Pictures: `docs/design/prototypes`.

- **A, Midnight on the Seine.** Dark city, lit stations, a narrow serif.
- **B, Paris field atlas.** Ivory paper, ink streets, blue water, red exceptions, a heavy sans-serif.

| Criterion | A | B | Better |
|---|---|---|---|
| Distinctive | Lit columns make availability visible at once, but dark maps are common | Looks like a printed plate, rare for a data product | B |
| Legible on a laptop | Station against the strongest street 5.7:1 | 1.8:1. Black dots sink into black streets. | A |
| Finding a station | Shortage against ground 5.9:1 | 3.8:1 | A |
| Continuity into replay | The same map, nothing covers it | The cover hides the map and slides away | A |
| Phone | Map stays visible above the station | Text and map split the screen | A |

**A was chosen.** B was right about three things, now in A: a river you see at first glance, one large figure (`0` against `?`), and two buttons that jump between a zero and a gap. The river in A had only 1.2:1 against the ground and was made brighter.

## Design system

| Role | Value |
|---|---|
| Page, panel, raised | `--deep`, `--panel`, `--lift` in `src/app.css` |
| Text, quiet text | `#f1ecdf`, `#b7c0c3` |
| Interface | limestone `#e8deca` |
| Bike or free dock | chartreuse `#c9e265` |
| Shortage | coral `#ff7a66` |
| Electric bike | blue `#5cb8ea` |
| Nothing captured | hatching, never a colour |
| Headlines and large figures | Imbue, a narrow serif with high contrast |
| Everything else | Archivo, slightly condensed |

Rules:

1. Chartreuse and coral belong to the data, and coral marks only a lack of what was asked for. Buttons and selections are limestone.
2. Shape carries the same meaning as colour: dot, ring, square, cross, dotted circle. In 3D a post is as tall as its docks, and the lit part is the bikes.
3. Unknown is a question mark and hatching. It is never zero, never an old value, never blank without a word.
4. Motion answers an action, and any touch cancels it. Nothing moves on its own, except once: the line sweeps to its place when a comparison opens.
5. No moving bikes, no traffic, no pulse on the feed. The source does not contain them.

## Architecture

```mermaid
flowchart LR
  P[("published schema,<br/>ops views")] -->|"reader role,<br/>read-only"| S["Starlette<br/>127.0.0.1"]
  M[("paris.pmtiles<br/>on disk")] --> S
  S -->|"/ and /api"| L[live page]
  S -->|"/demo/ and /demo/api"| D[synthetic page]
```

- **One page, one address.** View, station, both moments and filter are in the URL, so links, back and forward work.
- **One clock.** The map, the counts, the station and the pipeline all read the same selected slot. A new choice cancels the old request, so a late answer cannot win.
- **One layer for all stations.** `src/field.ts` draws marks and posts with WebGL and updates them in place. The comparison is the same layer, cut at the line.
- **Live and synthetic are separate** in database, API path, cache and page. Each address refuses a database of another kind, and the page refuses an answer with the wrong origin.
- **Bikes and docks are judged separately**, with one rule for the panel, the timeline and the map. A side that the station does not offer, or that nobody could judge, is never drawn as a shortage or as 0%.
- **Weekends and public holidays** form one group when a comparison is suggested, because both lack commuters. The calendar is the one of the database; `test/holidays.test.ts` compares the two.
- **Without WebGL**, a drawn map with the same stations replaces the map.
- **The previous dashboard** is still at `/classic/`.

React 19, TypeScript 7, Vite 8, MapLibre GL 6, PMTiles 4. No paid service, no key, no tracking.

The map file comes from the Protomaps build of 24 December 2026:

```text
pmtiles extract https://build.protomaps.com/20261224.pmtiles web/public/map/paris.pmtiles --bbox=2.14,48.73,2.56,48.97 --maxzoom=14
```

## API contract

`GET` only, JSON, this computer only. The same paths exist under `/demo`. Every answer starts with `origin` (`live` or `synthetic`).

| Path | Content |
|---|---|
| `/api/state` | Freshness, last 24 hours of slots, coverage per collector, open incidents, last copy from Drive |
| `/api/stations?period=` | Rates with hits, checks, days and coverage for each station, and for the network |
| `/api/hours` | Hits and checks per day and hour |
| `/api/station/{id}` | One row per slot for the last 7 published days. A slot without a capture has the state `missing`. `accepts_returns` is null where it is unknown. |
| `/api/replay` | One row per slot for the same 7 days: status, collector, file hash, citywide counts, when it was loaded, and the first publication that could contain it |
| `/api/frame/{slot}` | Every station in one slot: id, bikes, docks, mechanical, electric, state, accepts returns |
| `/api/collection` | 31 days of slots, incidents, publications, trial and drill results |

| Error | Code | When |
|---|---|---|
| `not_found` | 404 | Unknown station, period or malformed time |
| `nothing_published` | 409 | Database without a publication |
| `not_live` | 409 | The live address points at a database that is not live |
| `not_a_demo` | 409 | `/demo` points at a database that is not synthetic |
| `database_unreachable` | 503 | No connection. The page says so and tries again every 5 seconds. |

`replay` and `frame` carry `publication_id`. If the publication changes in between, the page refuses to mix the two versions and loads the new one. At most 4 requests use the database at once and the rest wait, because the reader role may hold only 10 connections.

`/api/replay` and `/api/frame` came with this interface. One dbt model has a new column, `accepts_returns` ([why and how](data-contract.md#the-column-accepts_returns-25-december-2026)). No metric definition or ranking limit was changed.

## Tests

Start the server first: `.\scripts\stack.ps1 dashboard`. Then, in `web`:

| Command | Checks |
|---|---|
| `npx tsc --noEmit` and `npm run build` | Types, and the page the server delivers |
| `npx vitest run` | Counting rules, comparison, journey of a capture |
| `npx playwright test` | The built page: use, failures, look at 11 sizes, and figures against raw rows |
| `node e2e/perf.mjs label demo` | First visit, panning, playback, memory |
| `node e2e/perf-paths.mjs label` | Frame times while playing, scrubbing and dragging the line |
| `node e2e/pictures.mjs folder` | Every view at nine sizes |
| `node e2e/walkthrough.mjs file.webm` | The recording. With `--captions`: the film of the demonstration. |
| `node e2e/poster.mjs` | The first picture of the cover. Run it when the cover's camera changes, then build again. |

Do not run more than four browsers at once on this laptop. With six, a first visit took up to 12 seconds and one test ran out of time.

Results, performance and weaknesses: [Phase II](design-phase-2.md#tests). The gates in `acceptance.md` cover this version, the interface included (G17).

## Defects worth remembering

| Found | Cause |
|---|---|
| The page vanished when stations were picked quickly | A request cancelled while its body arrived was treated as data |
| One station's history appeared under another's name | The old answer stayed on screen while the new one loaded |
| Every count showed 0 after a failed request | An empty station list was counted as zero stations |
| Requests failed during fast scrubbing | More connections than the reader role may hold |
| A gap said that neither collector had asked the feed | A cloud file could still have been on its way |
| Playback froze for 0.3 to 0.5 s | The Intel driver stalls when a page paints only a few times a second. The remedy, painting on, runs only on Intel graphics under Windows, and never with reduced motion. |
| Prototypes showed live data as invented | Opened outside `/demo/`, they asked the live address |
| A late capture was shown as published by an earlier run | The page compared slots, not loading times |
| A full station that only takes bikes back looked closed on the timeline (audit, VP-05) | One flag was used for both halves of a bar |
| "Never without a bike" beside a station that had been empty (audit, VP-17) | The sentence depended on the wrong list |
| After a rollback, three captured slots looked like gaps (audit, VP-06) | The page was told the age of the newer publication |

Each has a test or a measurement script, except the wording of the gap.
