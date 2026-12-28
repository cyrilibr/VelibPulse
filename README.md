# VélibPulse

Which Paris Vélib' stations repeatedly have no bike to rent, or no dock to return one? The public real-time feed exposes only the present snapshot, so VélibPulse records it every 15 minutes, preserves an immutable raw archive with SHA-256 provenance, transforms and tests station reliability metrics in PostgreSQL + dbt orchestrated by Airflow, and presents the history in an interactive MapLibre atlas.

**[Try the interactive demo →](https://cyrilibr.github.io/VelibPulse/)** *(runs directly in your browser on the synthetic city — no installation, account, or API key required)*

> **Honest status & demo disclosure:** VélibPulse **0.2.0rc2** has been **accepted** for software release readiness in an independent AI technical re-audit (25 December 2026), while real operational validation remains incomplete: the scheduled 48-hour cloud collector trial window (`1.0.0`, 25–27 December 2026) has ended, but its result is **not yet verified**, collector `1.1.0` is not yet deployed at Google, and the 14-day operational validation window has **not started**. The hosted GitHub Pages experience runs entirely on a deterministic **synthetic city** (420 invented stations, 8 simulated days with injected faults) to demonstrate the full Phase II interface without publishing private live observations. Unofficial project, not affiliated with Vélib' Métropole.

![VélibPulse Cover — 3D Paris skyline and synthetic city stations](docs/images/01-cover-1920.webp)

![Then and now — draggable comparison divider separating two historical observations](docs/images/02-then-and-now-1920.webp)

*Both screenshots and the hosted interactive demo show the synthetic city; all station counts are invented.*

## What you can explore in the hosted demo

- **Cinematic 3D Paris cover & atlas transition** — opens on the peak shortage moment and lays flat into the interactive atlas.
- **2D & 3D MapLibre cartography** — self-hosted Paris PMTiles vector basemap (`27.4 MB`) with WebGL station posts (height = docks, lit height = bikes).
- **Then-and-now comparison** — drag the divider across the map to compare two historical captures and inspect the five-way station transition tally.
- **Historical timeline playback & scrubbing** — 672 fifteen-minute slots across 7 days with synchronized bike and free-dock shortage tracks.
- **Station details & missing-data discipline** — observed zeros (`0`) are explicitly separated from missing captures (`?` + hatching), never filled in or coerced to zero.
- **Patterns & Pipeline observability** — hourly/station reliability patterns, dual-collector (`cloud` + `laptop`) capture rails, capture-to-publication lineage, and controlled fault-drill trace.

## System architecture

```mermaid
flowchart LR
  F[Vélib' GBFS feed] -->|"Airflow, every 15 min"| A[("immutable raw archive<br/>exact bytes + SHA-256")]
  F -->|"Google Apps Script, every 5 min"| G[cloud collector] -->|private Drive sync| A
  A --> R[(PostgreSQL raw)] --> D[dbt: history,<br/>marts, tests]
  D -->|atomic schema swap| P[(published schema)] --> S[React + MapLibre atlas]
```

## Technical documentation

- [Architecture & engineering decisions](docs/architecture.md)
- [Data contract & freshness rule](docs/data-contract.md) — including the finding that `last_reported` refreshes roughly hourly while bike counts change within a minute
- [Metrics & ranking methodology](docs/metrics.md) — pickup/return stockout rates, `accepts_returns` tri-state handling, and the 24-check / 3-day / 70%-coverage ranking rule
- [Interface architecture & API contract](docs/frontend.md)
- [Phase II design iteration, critique & lab measurements](docs/design-phase-2.md)
- [Static demo adaptation](static-demo/README.md)
- [Third-party notices & data disclosures](THIRD_PARTY_NOTICES.md)

## Repository scope & limitations

Original software and associated software documentation are licensed under [MIT](LICENSE), to the extent of the owner's rights. Station datasets (including synthetic data), raw captures, data-derived outputs, map data, map tiles and third-party assets are excluded from this grant and retain their applicable terms.

- **Public-safe release:** This repository currently publishes documentation, synthetic screenshots, third-party notices, and the browser-only static demo adaptation. Backend orchestration, dbt models, collector code, and private operational records remain local. An independent AI technical audit on 25 December 2026 rejected the initial `0.1.0` candidate, conditionally accepted `0.2.0rc1`, and **accepted** `0.2.0rc2` (on which this demo is based) for software release readiness. Software acceptance is separate from long-term operational reliability: the scheduled 48-hour cloud trial window (`1.0.0`) has ended, but its result is not yet verified and the 14-day operational gate has not started.
- **Operational limits:** A missed 15-minute slot is permanently lost and shown as missing. Rates are shares of eligible checks rather than continuous time. No external user study or physical mobile/screen-reader audit has been run yet.
- **Authorship:** Designed and directed by Cyril Ibrahim with substantial AI engineering assistance (Claude Code / Antigravity).
- **Attribution:** Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL), vector tiles by [Protomaps](https://protomaps.com), commune outlines from geo.api.gouv.fr (Licence Ouverte 2.0). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
