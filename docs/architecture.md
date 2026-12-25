# Architecture and decisions

```mermaid
flowchart LR
  F[Vélib' GBFS feed] -->|"Airflow, every 15 min"| C[laptop capture]
  F -->|"Google timer, day and night"| G[cloud collector]
  G --> V[("private Drive folder<br/>zip: bytes + receipt")]
  V -->|copy| I[cloud import, hash checked]
  C --> A[("archive on disk<br/>exact bytes + manifest")]
  I --> A
  A -->|load, no network| R[("PostgreSQL raw")]
  R --> L["ledgers: every expected slot,<br/>per collector and combined"]
  R --> D[dbt: history, facts, marts, tests]
  L --> D
  D -->|only if all tests pass| P[("published schema")]
  P --> S["read-only API<br/>+ React interface"]
  L --> S
  L --> H[health checks] --> N[incidents and local log]
```

Airflow runs four DAGs: `velib_status` and `velib_cloud_import` every 15 minutes, `velib_metadata` every 6 hours, `velib_publish` hourly. They only call the `velibpulse` command, so every step also runs by hand.

## Decisions

**1. The archive comes before the database.** Capture writes the exact bytes and a manifest to disk and never opens a database connection. A database outage therefore costs no data. The database can be rebuilt from the archive.

**2. One accepted capture per slot, claimed on disk.** The claim is a hard link, which the file system creates atomically and only once. PostgreSQL enforces the same rule again with a partial unique index. A crash between payload and manifest leaves an orphan that the retry finds and reuses, so it makes no second request.

**3. Expected slots are calculated.** The ledger is a view over the recorded start time. A log of runs would hide exactly the slots where nothing ran.

**4. A late run does not fetch.** `catchup=False` still lets Airflow start one run for the latest tick after an outage. The command compares that slot with the clock and refuses if it has passed.

**5. Loading and building exclude each other.** A build reads the landing tables several times, so a load in between would make its models disagree. Both take the same lock in the same order: a build waits up to 90 seconds for a running load, a load waits up to two minutes and then leaves its files for the next run. Nothing is lost by that, because the archive is complete before a load begins.

**6. Incremental facts replace whole slots.** Late captures, and late metadata, change more than their own rows. Replacing every affected slot keeps the incremental result equal to a full rebuild, and a test proves it.

**7. Publication is a schema swap.** dbt builds and tests in `wh_build`. One transaction then renames it to `published` and keeps the old version for rollback. A failed test leaves readers on the last good version. A rollback records which publication it brought back, so its age and reach are shown and not those of the newer one.

**8. One database, one origin.** Live, drill and synthetic data cannot share a database. The loader refuses the second kind, and each address of the interface refuses every kind but its own: `/` serves live data only, `/demo/` synthetic data only.

**9. Capture uses only the standard library.** The part that must not fail has no dependencies to break. The cost is about 40 lines of HTTP handling.

**10. dbt-core 1.11.9, not 1.12.** Version 1.12 adds an experimental parser package that downloads a large binary during installation, outside the lockfile. Nothing here needs it.

**11. A second collector outside the laptop.** The feed has no history, so a sleeping laptop loses data for good. A Google Apps Script captures independently and Airflow imports the result. Airflow therefore schedules the laptop captures, the imports and the publications, but not the cloud captures. The script does as little as possible: fetch, hash, store. Every judgement stays in the tested Python code. Details

**12. Two collectors, one accepted capture per slot.** Both write to the same archive and compete for the same slot claim. The loser is kept as `superseded`. Coverage is counted per collector and combined, because one combined figure would hide a dead collector.

**13. The copy from Drive runs on Windows.** Docker containers cannot read the virtual drive that Drive for desktop creates. A minimised window copies new files into the project folder. No Google password or token is stored on the laptop for this project.

**14. The gates do not trust the pipeline they judge.** The 14-day gate compares each published slot with the landed rows by its own SQL, and the trial report compares archive, receipts and database. A gate has a result for missing evidence (`INCONCLUSIVE`), so that "we cannot know" never becomes a pass.

**15. The interface is static files and seven read-only addresses.** It replaced Streamlit, which could not show the map, the slot record and the keyboard behaviour well. Two of the seven serve the replay: one row per slot, and one slot at a time for all stations. [Design, API and tests](frontend.md). The Python server adds two packages, runs as the read-only role in a read-only transaction, and accepts requests for this computer only. If it breaks, no capture is affected. The cost is a Node build step for whoever changes the interface; the built files are part of the audit bundle.

## Rejected

| Option | Why |
|---|---|
| Kafka, Spark | One 467 kB payload every 15 minutes. This is micro-batch, not streaming. |
| Celery, Redis | One machine and at most two tasks at once. LocalExecutor is enough. |
| Kubernetes | Nothing to scale |
| dbt snapshots for station history | They record when dbt ran, not when the metadata was received, and cannot be replayed out of order |
| Forecasting | Needs a reliable history first |
| GitHub Actions as the cloud collector | Scheduled runs can be delayed or dropped, and a private repository has limited free minutes |
| Cloudflare Worker as the cloud collector | Works, and is the fallback. It needs a new account and a second storage service. |
| Drive API from Airflow | Would need a Google Cloud project and a stored token. Drive for desktop is already installed. |

## Limits

- The cloud collector runs at Google since 25 December 2026 and its files arrive. Its 48-hour trial is not finished, so do not rely on it yet.
- The cloud collector depends on a free service without an uptime promise, and both collectors depend on the same feed.
- Results are only as fresh as the last time the laptop was on. The cloud protects the data, not the publication.
- Airflow's own metadata is in the same PostgreSQL server as the warehouse. If the server is down, no new DAG runs start. Capture survives a database outage only when it is run by hand or is already running.
- `verify` finds damage and mix-ups in the archive. It does not protect the archive from someone who can write to this disk. [What it proves](data-contract.md#what-verify-proves)
- A request that reaches the interface's database thread cannot be cancelled when its reader leaves. At most four run at once and each ends after 15 seconds.
- Airflow's simple login is meant for local development.
- Compose here is a demonstration. The Airflow project itself advises against using it for production.

## What production would need

Two always-on collectors in different places writing to object storage with versioning. A managed scheduler and database. Alerts that reach a person. A secrets manager, an egress allow-list, tested off-site backups and a written retention policy.
