# Phase II: the second design iteration

25 December 2026. Everything here shows the synthetic city; its numbers are invented. Sections marked *judgment* are the author's opinion, not a result.

| Evidence | Where |
|---|---|
| Walkthrough, 54 seconds, silent | [`walkthrough.webm`](walkthrough.webm) |
| Best pictures, full size | [`portfolio`](portfolio) |
| Before and after at nine window sizes | [`before-after`](before-after) |
| The product after each round of work | [`passes.webp`](passes.webp) |
| The three studies | [`studies`](studies) |
| Measurements and test output | [`evidence`](evidence) |

## What changed

- **Then and now** is the signature. One map, two captures. Left of a line you drag, the city as it was; right of it, the city as it is. Beside it, a tally sorts every station into five groups that add up to the whole city: had a bike and now none, the reverse, none both times, a bike both times, cannot be compared.
- **The cover** opens on the worst moment of the timeline and says so. The title stands in the sky behind the city. Entering the atlas lays the camera flat, so the ground rises over the title.
- **A post is a station.** Its height is the number of docks, its lit part the bikes. It replaces columns whose height nobody could read.
- **One timeline for the week**, with "No bike" above the line and "No free dock" below, on one shared scale. Missing captures are hatched and keep their width.
- **Patterns** has no cards. The hour table and the station chart state their finding in the title, and hours and stations open on the map.
- **Pipeline** follows one capture through the system. A solid line means the database holds proof of that step.

## Audit of the first version

| Severity | Weakness | Now |
|---|---|---|
| High | No way to compare two moments | Then and now |
| High | Column height meant nothing a visitor could guess, and columns looked like buildings | Posts, with a two-item legend on the cover |
| High | Playback froze for 0.3 to 0.5 s | Fixed, see [Performance](#performance) |
| High | "Has bikes" left out stations that had bikes but no free dock | Groups follow what was asked for: a bike, or a dock |
| High | The interface never said which moment was worth looking at | Cover, Patterns and the comparison lead to the worst one |
| Medium | Filters looked like a settings panel in a box | Set in type on the map, no box |
| Medium | The timeline showed one day and explained itself in a footnote | The whole week, labelled at the line |
| Medium | The title sat close to its question, and was repeated in the header | Title and question are separate; the header carries only the name |
| Medium | Filled labels in the header competed with the page | One solid button per view |
| Medium | Coral marked an old zero and a lack nobody had asked about | Coral only for a lack of what was asked for |
| Low | 420 stations were rebuilt as map data for every step of playback | One WebGL layer updates in place |

## Three studies

All ran in the browser on the same data and are still open at `/demo/prototypes/?direction=seam`, `=plate` and `=lens`.

- **Seam**: the title in the sky, one line between two moments.
- **Plate**: a printed atlas plate. A large tally at the left, a flat map, changes marked in place.
- **Lens**: the map fills the window and a glass shows the earlier moment under the pointer.

*Judgment*, on the brief's ten criteria. Performance was not measured separately, because all three used one engine.

| Criterion | First version | Seam | Plate | Lens |
|---|---|---|---|---|
| First impression | Good | **Best**: city and title are one picture | Sober, looks like a report | Strong, but the large hour covers the map |
| Originality | Familiar dark 3D map | **Title behind the horizon** | Low | High |
| Map legibility | Good flat, poor in 3D | Good | **Best** | Poor: always tilted |
| Typography | Good | **Best** | Good | Figures too loud |
| Analytical clarity | One moment only | Good: whole regions side by side | **Best**: the tally leads | Weak: only what is under the glass |
| Coherence | Boxes over a map | **One surface** | Map and tally are two halves | One surface |
| Interaction | None for change | **Works by drag, tap and keyboard** | None needed | Needs a pointer that hovers |
| Phone | Fair | **Good** | Tally pushes the map away | Finger hides the glass |
| Performance | Playback froze | One engine | One engine | One engine |
| Maintenance | Three station layers | **One layer, one line** | One layer | Extra clipping |

**Seam was chosen**, with the tally from Plate. Published work found swiping and lenses fastest for comparing two dates on a map (Svicarovic et al., EuroVis 2021; read as an abstract only).

## Three passes

1. **Composition.** Title, horizon and question at nine sizes; the wordmark became a wheel of 24 spokes, one per hour of the record, with a spoke missing where nothing was captured.
2. **Interaction**, judged on a recording. A thin ring now marks stations that lacked a bike at the other moment, so changes can be seen without dragging. The cover leads into the comparison.
3. **Removal.** Gone: the animation library, the boxes around the controls, the filled header labels, hour labels on days that are not selected, one station symbol, and part of the explanatory text.

A last look at the finished build at all sizes, with live data as well, found seven more defects. All are fixed: a squashed dot and broken fact table at 768 px, a headline over the dates at 360 px, a notice over the dates, a four-digit number touching its label, the word "Weekdays" lying over three hours of its own chart, colliding scale labels, and the prototypes described next. The overlap test now covers these texts and was shown to fail on a faulty build.

**A serious one:** the first-phase prototypes, opened at `/prototypes/`, loaded live data under the label "Synthetic city, invented data". They now always use the synthetic city, and a test guards it.

## Critique

Five separate review agents, not people: a product designer, an information-visualisation specialist, a performance engineer, a data engineer and an accessibility reviewer. They read the code and used the running product.

| Reviewer | Most useful findings that were applied |
|---|---|
| Product design | Open on a moment that shows the problem. The two halves of the timeline had different scales. |
| Visualisation | A "typical day" from five days claimed too much. It now names how many days it rests on, and hours with few checks cannot be called the worst. |
| Performance | Files were fetched again on each visit. Map code loaded on pages without a map. Fast scrubbing asked for every moment on the way. |
| Data | A capture that arrived late was shown as published by a run that could not have contained it. The page claimed success for steps it had no proof of. |
| Accessibility | The hour table had a tab stop for every hour; now it has one, with arrow keys. Focus was hidden under the header. Controls disappeared at high zoom. |

Not applied, because they need a decision by the owner: see [Weaknesses](#weaknesses).

## Performance

Laboratory numbers on one laptop: i7-1360P, Intel Iris Xe, 16 GB, Windows 11, headless Chromium, localhost. Not data from visitors.

**Freezes.** Longest frame in milliseconds, 1920×1080 at 125 %, three runs each. "Before" is the first version on the same data. ([`perf-paths.json`](evidence/perf-paths.json))

| Path | Before | After |
|---|---|---|
| Play with a station open | 478, 19, 391 | 19, 18, 19 |
| Play in 3D | 19, 478, 459 | 19, 19, 19 |
| Play on Patterns | 354, 460, 388 | 19, 19, 19 |
| Drag along the timeline | 19, 19, 18 | 19, 18, 19 |
| Drag the comparison line, flat | – | 19, 19, 36 |
| Drag the comparison line, 3D | – | 19, 19, 19 |

The time was lost inside the Intel graphics driver, whenever the page painted only a few times a second. A page that paints on every frame does not freeze. So one invisible pixel now keeps moving during playback and while a hand is at work. An earlier note here said the page could not prevent the freeze. That was wrong.

With reduced motion the pixel moves only during playback, so dragging may still freeze there on this driver.

**First visit**, median of five new browsers each, both versions behind the same server, alternating ([file](evidence/perf-first-visit-same-server.json)):

| | Before | After |
|---|---|---|
| First paint | 324 ms | 348 ms |
| Map finished | 1,783 ms | 1,891 ms |
| Downloaded | 5.2 MB | 4.2 MB |

There is **no gain in speed on the first visit**. The map finishes about 100 ms later, because its code now loads only on pages that show a map. These times depend strongly on what else the laptop does: the same build measured 352 ms and 752 ms for first paint within an hour.

| Other | Before | After |
|---|---|---|
| Select a station | 32 ms | 30 ms |
| Median frame while panning, flat and 3D | 17.6 ms | 17.7 ms |
| Script memory after 36 page changes | 14.7 MB | 13.4 MB |
| Whole browser | 498 to 546 MB | 462 to 481 MB |
| Moments requested while dragging across the week | 59 | 10 to 32 |

The browser drew about 57 frames a second in every idle test here, so 17.7 ms means that no frame was lost.

## Tests

On the final build: 76 browser tests, 46 interface unit tests, 15 for the cloud script and 147 in Python, all passed. The database tests used throwaway databases. ([output](evidence/tests.txt))

- Counts, the then-and-now tally and the "half of all shortages" figure are recomputed from the raw rows by separate code.
- Lighthouse accessibility is 100 on four pages and on the phone atlas. Automated rules find only part of the problems.
- Firefox 162 and WebKit 27.2 opened every view without a page error. Forced colours were checked by eye, light and dark.
- No accessibility test, metric definition or database schema was relaxed. The approved pictures of Patterns and Pipeline were renewed, because the design changed.

## Weaknesses

1. **A dark map with bright points is still a familiar look.** The sky title, posts and timeline make it recognisable, not unique.
2. **The live city has six captures from one evening.** The comparison, the hours and the rankings can be shown only with invented data for now.
3. **In 3D, distant posts hide each other**, most in the live city with 1,526 stations. The flat map is the one to read.
4. **On a phone the map cannot show all of Paris** at a readable size, and at 360 px the last stop of the pipeline falls below the fold.
5. **Half a gigabyte of memory** for the browser is still a lot beside Docker.
6. **Below 360 px** everything can be reached, but it is not a designed layout.
7. The walkthrough is 21 MB and a WebM file. Some sites accept only MP4.

Decided by the owner on 25 December 2026, after this phase:

- **Free docks over time** used to leave out stations that take bikes back but do not rent. The published history now stores it, in the column [`accepts_returns`](../../data-contract.md#the-column-accepts_returns-25-december-2026).
- **New stations** stay unranked until they cover 70 % of the whole record. The [limitation is documented](../../metrics.md#ranking); the method is unchanged.

Still open:

- The results of dbt's tests are not stored per publication, so the page can only say that a publication passed.

## Not verified

- No person has tried it. "Understood in seconds" is untested.
- No physical phone, touch screen or screen reader.
- The regular Airflow stack beside the page, because starting it resumes live collection.
- The state of the cloud collector. The page shows only what has reached this laptop.
