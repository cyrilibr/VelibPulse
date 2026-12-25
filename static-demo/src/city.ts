import 'maplibre-gl/dist/maplibre-gl.css';
import { addProtocol, type GeoJSONSource, Map as GLMap, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { Protocol } from 'pmtiles';
import type { Problem } from './api';
import { type Mark, type Split, stationField } from './field';
import { RAMP } from './theme';
import { findGround, type Ground, groundStyle, type Palette } from './ground';

export type { Mark, Split } from './field';
setWorkerUrl(workerUrl);
addProtocol('pmtiles', new Protocol().tile);

export interface View { center: [number, number]; zoom: number; pitch?: number; bearing?: number; padding?: Partial<Record<'top' | 'right' | 'bottom' | 'left', number>> }

export interface City {
  readonly map: GLMap;
  readonly ground: Ground;
  show(marks: Mark[], problem: Problem): void;
  /** Where the earlier observation is shown instead of the selected one. */
  split(s: Split): void;
  /** Whether a point of the map shows the earlier observation. */
  early(x: number): boolean;
  select(id: string | null): void;
  look(view: View, ms: number): void;
  /** Buildings as solids, or as flat blocks. */
  detail(solid: boolean): void;
  /** The station under a point of the map, if any. */
  at(x: number, y: number): string | null;
  /** Rates over the recorded period instead of one moment. null goes back to the moment. */
  risk(rates: { lon: number; lat: number; id: string; rate: number | null }[] | null): void;
  /** Draw fewer pixels on a slow computer. */
  light(on: boolean): void;
  destroy(): void;
}
interface Options { palette: Palette; view: View; onPick: (id: string) => void; onHover?: (id: string | null, at?: { x: number; y: number }) => void; onLost: () => void; onFirstPaint?: () => void }

/** Throws if WebGL 2 is unavailable; the caller then shows the flat drawing. */
export async function openCity(box: HTMLElement, o: Options): Promise<City> {
  const p = o.palette;
  const [ground] = await Promise.all([findGround(), document.fonts.load(`24px "${p.sans}"`), document.fonts.load(`24px "${p.serif}"`)]);
  const map = new GLMap({
    container: box, style: groundStyle(p, ground), attributionControl: false, maxPitch: 76, minZoom: 9.4, maxZoom: 17.5,
    maxBounds: [[1.86, 48.58], [2.84, 49.12]], center: o.view.center, zoom: o.view.zoom, pitch: o.view.pitch ?? 0, bearing: o.view.bearing ?? 0,
    cooperativeGestures: innerHeight <= 520, // a very low window scrolls as a page, and the map must not catch the wheel
    pixelRatio: Math.min(devicePixelRatio, 2), fadeDuration: 120, canvasContextAttributes: { antialias: false, powerPreference: 'high-performance' },
  });
  if (o.view.padding) map.setPadding({ top: 0, right: 0, bottom: 0, left: 0, ...o.view.padding });
  // Only these drivers stall when a page paints rarely, so only there one point keeps painting: see `.awake` in app.css.
  const gl = map.getCanvas().getContext('webgl2'), card = gl?.getExtension('WEBGL_debug_renderer_info');
  document.documentElement.toggleAttribute('data-stalls', !!card && /Windows/.test(navigator.userAgent) && /Intel/.test(String(gl!.getParameter(card.UNMASKED_RENDERER_WEBGL))));
  map.getCanvas().setAttribute('aria-label', 'Map of stations. The station list has the same content.');
  await new Promise<void>((done) => map.once('style.load', () => done()));

  const none = { type: 'FeatureCollection' as const, features: [] };
  const field = stationField(map, p);
  map.addLayer(field.layer);
  map.addSource('risk', { type: 'geojson', data: none });
  map.addLayer({ id: 'risk', type: 'circle', source: 'risk', layout: { visibility: 'none', 'circle-sort-key': ['get', 'rate'] }, paint: {
    'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, ['case', ['<', ['get', 'rate'], 0], 1.6, ['+', 2.4, ['*', 7, ['sqrt', ['max', 0, ['get', 'rate']]]]]], 15, ['case', ['<', ['get', 'rate'], 0], 4, ['+', 6, ['*', 20, ['sqrt', ['max', 0, ['get', 'rate']]]]]]],
    'circle-color': ['step', ['get', 'rate'], p.mute, 0, RAMP[0]!, 1e-9, RAMP[1]!, 0.1, RAMP[2]!, 0.25, RAMP[3]!, 0.5, RAMP[4]!], 'circle-stroke-width': 1.2, 'circle-stroke-color': p.halo } });
  map.addSource('picked', { type: 'geojson', data: none });
  map.addLayer({ id: 'picked', type: 'circle', source: 'picked', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 9, 14, 17, 16, 24], 'circle-color': 'transparent', 'circle-stroke-width': 2, 'circle-stroke-color': p.ink } });
  map.addLayer({ id: 'picked-name', type: 'symbol', source: 'picked', layout: { 'text-field': ['get', 'name'], 'text-font': [p.sans], 'text-size': 14, 'text-anchor': 'top', 'text-offset': [0, 1.7], 'text-allow-overlap': true, 'text-max-width': 14 }, paint: { 'text-color': p.ink, 'text-halo-color': p.halo, 'text-halo-width': 2 } });

  // Where the ground ends. The page puts its sky above this line.
  map.on('render', () => { const y = map.getPitch() > 40 ? field.horizon() : -99; box.parentElement?.style.setProperty('--horizon', `${Math.max(-99, y).toFixed(1)}px`); });

  let marks: Mark[] = [], rates: { id: string; lon: number; lat: number; rate: number | null }[] | null = null, picked: string | null = null;
  let ringed: string | undefined;
  const ring = () => {
    const s = marks.find((x) => x.id === picked);
    if (s?.id === ringed) return; // a step in time moves no station
    ringed = s?.id;
    map.getSource<GeoJSONSource>('picked')?.setData({ type: 'FeatureCollection', features: s ? [{ type: 'Feature', properties: { name: s.name }, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } }] : [] });
  };
  const under = (x: number, y: number) => {
    const s = field.near(x, y);
    return s && (rates ? rates.some((r) => r.id === s.id) : true) ? s : null;
  };
  // A click beside every station centres the map there: a way to move it without dragging.
  map.on('click', (e) => { const s = under(e.point.x, e.point.y); if (s) o.onPick(s.id); else map.easeTo({ center: e.lngLat, duration: document.documentElement.hasAttribute('data-calm') ? 0 : 350, essential: true }); });
  let hovered: string | null = null;
  map.on('mousemove', (e) => {
    if (map.isMoving()) return;
    const s = under(e.point.x, e.point.y), id = s?.id ?? null;
    map.getCanvas().style.cursor = s ? 'pointer' : '';
    if (id !== hovered) o.onHover?.((hovered = id), s ? field.spot(s) : undefined);
  });
  const clear = () => { if (hovered) o.onHover?.((hovered = null)); };
  map.on('movestart', clear); map.on('mouseout', clear);
  map.on('webglcontextlost', o.onLost);
  map.once('idle', () => o.onFirstPaint?.());
  // Any touch of the map ends a camera flight at once.
  const stop = () => map.stop();
  for (const type of ['pointerdown', 'wheel', 'keydown']) map.getCanvas().addEventListener(type, stop, { passive: true });

  return {
    map, ground,
    show(next, problem) { const same = marks.length === next.length; marks = next; field.show(next, problem); if (!same || picked) ring(); },
    split: field.split, early: field.early,
    select(id) { picked = id; ring(); },
    look(v, ms) {
      const to = { center: v.center, zoom: v.zoom, pitch: v.pitch ?? 0, bearing: v.bearing ?? 0, padding: { top: 0, right: 0, bottom: 0, left: 0, ...v.padding } };
      if (ms) map.easeTo({ ...to, duration: ms, essential: true, easing: (t) => 1 - (1 - t) ** 3 }); else map.jumpTo(to);
    },
    at: (x, y) => under(x, y)?.id ?? null,
    risk(next) {
      rates = next;
      map.setLayoutProperty('risk', 'visibility', rates ? 'visible' : 'none');
      map.setLayoutProperty('stations', 'visibility', rates ? 'none' : 'visible');
      map.getSource<GeoJSONSource>('risk')?.setData({ type: 'FeatureCollection', features: (rates ?? []).map((s) => ({ type: 'Feature', properties: { id: s.id, rate: s.rate ?? -1 }, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } })) });
    },
    light(on) { map.setPixelRatio(on ? 1 : Math.min(devicePixelRatio, 2)); },
    detail(solid) {
      if (!map.getLayer('buildings')) return;
      map.setLayoutProperty('buildings', 'visibility', solid ? 'visible' : 'none');
      map.setLayoutProperty('buildings-flat', 'visibility', solid ? 'none' : 'visible');
      for (const id of ['place-names', 'limit']) map.setLayoutProperty(id, 'visibility', solid ? 'none' : 'visible'); // seen from the side, names only clutter the skyline
    },
    destroy() { map.remove(); },
  };
}
