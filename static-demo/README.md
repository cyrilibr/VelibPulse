# VélibPulse Static Interactive Demo

The browser-only version of the VélibPulse interface (React, TypeScript, MapLibre), hosted at https://cyrilibr.github.io/VelibPulse/

## How it works

The local system answers the interface from PostgreSQL through a small Starlette server. The hosted demo has no server: with `VITE_STATIC_DEMO=1`, `src/static.ts` answers the same requests from exported JSON files (`public/static-api/`), and the map comes from `public/map/paris.pmtiles` through HTTP Range requests. All other code is the code of the main project.

- **Synthetic data only:** 420 invented stations, 8 simulated days, 672 quarter-hours in the timeline, with collection faults built in on purpose. A file that is not marked `synthetic` is refused.
- **No backend and no API key.** The page asks no other site for anything.

The data and the map are not on the `main` branch because of their size. They are on `gh-pages`.

## Test and build

```bash
npm ci
npm test
VITE_STATIC_DEMO=1 npm run build
```

`npm test` needs neither the data nor the map. If `public/static-api/` is present, it also checks those files. The site expects to live under `/VelibPulse/`; `VITE_BASE_PATH` changes that. (Git Bash on Windows rewrites such a value into a file path, so leave it unset there.) To build a complete site, copy `static-api/` and `map/` from `gh-pages` into `public/` first.
