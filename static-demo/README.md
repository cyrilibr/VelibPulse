# VélibPulse Static Interactive Demo

This directory contains the browser-only static adaptation of the VélibPulse Phase II React + TypeScript + MapLibre interface, hosted at:

https://cyrilibr.github.io/VelibPulse/

## How it works

The hosted demo replaces the local FastAPI/Starlette + PostgreSQL API (`src/api.ts`) with a static fixture adapter (`VITE_STATIC_DEMO=1`) that reads deterministic synthetic-city JSON exports (`public/static-api/`) and serves the Paris vector basemap (`public/map/paris.pmtiles`) over HTTP Range requests.

- **Synthetic dataset:** 420 invented stations (`Synthetic 1`–`Synthetic 420`), 8 simulated days (672 15-minute slots in the 7-day replay window), and injected collection faults (`missed`, `failed`, `stale`, `frozen`, `conflict`, `bare`, `absent`).
- **No live data:** Zero real Vélib' station observations or identifiers are included.
- **No backend or API keys:** Runs entirely in the browser over HTTPS.

## Local build

Once synthetic static fixtures (`public/static-api/`) and `public/map/paris.pmtiles` are present:

```bash
npm ci
VITE_STATIC_DEMO=1 VITE_BASE_PATH=/VelibPulse/ npm run build
```
