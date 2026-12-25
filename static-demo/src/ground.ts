import type { Feature } from 'geojson';
import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';
import outlines from './map.json';

export interface Palette {
  land: string; water: string; shore: string; green: string; building: string; roof: string; minor: string; major: string; grand: string; rail: string; limit: string;
  label: string; halo: string; waterLabel: string; haze: string;
  ok: string; alert: string; mute: string; ink: string;
  serif: string; sans: string; buildingOpacity: number;
}

export type { Ground } from './credit';
import type { Ground } from './credit';
export const LOCAL_TILES = `${import.meta.env.BASE_URL}map/paris.pmtiles`;
const ONLINE_TILES = 'https://tiles.openfreemap.org/planet';

/** The paths in map.json use the flat projection of scripts/build_map.py. This turns them back into degrees. */
const COS = Math.cos((48.86 * Math.PI) / 180);
const degrees = (d: string) => d.split('M').filter(Boolean).map((part) => part.replace('Z', '').split('L').map((p) => {
  const [x, y] = p.split(' ').map(Number) as [number, number];
  return [2.35 + x / COS / 1000, 48.86 - y / 1000];
}));
const shapes = (items: { name: string; d: string }[], type: 'MultiLineString' | 'Polygon') => ({
  type: 'FeatureCollection' as const,
  features: items.flatMap((i): Feature[] => {
    const make = (geometry: Feature['geometry']): Feature => ({ type: 'Feature', properties: { name: i.name }, geometry });
    return type === 'Polygon' ? degrees(i.d).map((ring) => make({ type, coordinates: [ring] })) : [make({ type, coordinates: degrees(i.d) })];
  }),
});

const RIVER: [string, number, number, number][] = [
  ['La Seine', 2.3175, 48.86365, 6], ['La Seine', 2.3693, 48.8409, 40], ['La Seine', 2.2768, 48.8481, -50], ['La Seine', 2.2262, 48.8655, -78], ['La Seine', 2.4085, 48.8085, 62], ['La Marne', 2.468, 48.8165, 0],
];
const zoomed = (...stops: number[]): ExpressionSpecification => ['interpolate', ['exponential', 1.6], ['zoom'], ...stops] as ExpressionSpecification;

/** The base map only. Station layers are added by city.ts. */
export function groundStyle(p: Palette, ground: Ground): StyleSpecification {
  const pm = ground === 'local';
  const base = { source: 'ground' } as const;
  const roads = pm ? 'roads' : 'transportation';
  const oneOf = (key: string, ...values: string[]): ExpressionSpecification => ['match', ['get', key], values, true, false];
  // Three weights of road: the boulevards that shape Paris, the streets that join them, and the rest.
  const major = pm ? oneOf('kind', 'highway', 'major_road') : oneOf('class', 'motorway', 'trunk', 'primary', 'secondary', 'tertiary');
  const grand = pm ? oneOf('kind_detail', 'motorway', 'trunk', 'primary') : oneOf('class', 'motorway', 'trunk', 'primary');
  const minor = pm ? oneOf('kind', 'minor_road') : oneOf('class', 'minor', 'service');
  const rail = pm ? oneOf('kind_detail', 'rail') : oneOf('class', 'rail'); // not the metro: it is underground
  const height = ['get', pm ? 'height' : 'render_height'] as ExpressionSpecification;
  const foot = ['coalesce', ['get', pm ? 'min_height' : 'render_min_height'], 0] as ExpressionSpecification;

  const tiles: LayerSpecification[] = ground === 'outline' ? [
    { id: 'communes', type: 'line', source: 'communes', paint: { 'line-color': p.minor, 'line-width': 1 } },
    { id: 'rivers', type: 'line', source: 'rivers', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': p.water, 'line-width': zoomed(10, 5, 14, 40) } },
  ] : [
    pm ? { id: 'green', type: 'fill', ...base, 'source-layer': 'landuse', filter: oneOf('kind', 'park', 'garden', 'wood', 'forest', 'cemetery', 'nature_reserve'), paint: { 'fill-color': p.green } }
      : { id: 'green', type: 'fill', ...base, 'source-layer': 'landcover', paint: { 'fill-color': p.green } },
    { id: 'water', type: 'fill', ...base, 'source-layer': 'water', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': p.water } },
    { id: 'shore', type: 'line', ...base, 'source-layer': 'water', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'line-color': p.shore, 'line-width': zoomed(11, 0.6, 16, 2) } },
    { id: 'canal', type: 'line', ...base, 'source-layer': pm ? 'water' : 'waterway', filter: ['all', ['==', ['geometry-type'], 'LineString'], oneOf(pm ? 'kind' : 'class', 'canal')], minzoom: 11.5, paint: { 'line-color': p.water, 'line-width': zoomed(11.5, 1, 14, 3, 16, 10) } },
    { id: 'rail', type: 'line', ...base, 'source-layer': roads, filter: rail, minzoom: 11, paint: { 'line-color': p.rail, 'line-width': zoomed(11, 0.4, 16, 1.6), 'line-dasharray': [4, 2] } },
    { id: 'minor', type: 'line', ...base, 'source-layer': roads, filter: minor, minzoom: 12.5, layout: { 'line-cap': 'round' }, paint: { 'line-color': p.minor, 'line-width': zoomed(12.5, 0.4, 14, 1, 17, 9), 'line-opacity': ['interpolate', ['linear'], ['zoom'], 12.5, 0, 13.3, 1] } },
    { id: 'major', type: 'line', ...base, 'source-layer': roads, filter: major, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': p.major, 'line-width': zoomed(9, 0.2, 12, 0.7, 14, 2, 17, 14) } },
    { id: 'grand', type: 'line', ...base, 'source-layer': roads, filter: grand, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': p.grand, 'line-width': zoomed(9, 0.4, 12, 1.4, 14, 3.4, 17, 20) } },
    { id: 'buildings-flat', type: 'fill', ...base, 'source-layer': pm ? 'buildings' : 'building', minzoom: 13, paint: { 'fill-color': p.building, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0, 14, p.buildingOpacity] } },
    { id: 'buildings', type: 'fill-extrusion', ...base, 'source-layer': pm ? 'buildings' : 'building', minzoom: 11.5, layout: { visibility: 'none' }, filter: ['>', ['coalesce', height, 0], 0],
      paint: { 'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', height, 0], 0, p.building, 60, p.roof], 'fill-extrusion-height': ['+', height, 2], 'fill-extrusion-base': foot, 'fill-extrusion-opacity': 1, 'fill-extrusion-vertical-gradient': true } },
  ];
  const labels: LayerSpecification[] = [
    { id: 'limit', type: 'line', source: 'limit', layout: { 'line-join': 'round' }, paint: { 'line-color': p.limit, 'line-width': zoomed(10, 1, 14, 2.2), 'line-dasharray': [1, 2.2], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 13, 1, 14.5, 0.3] } },
    { id: 'river-names', type: 'symbol', source: 'river-names', minzoom: 11.6, layout: { 'text-field': ['get', 'name'], 'text-font': [p.serif], 'text-size': zoomed(12, 13, 15, 26), 'text-letter-spacing': 0.32, 'text-rotate': ['get', 'turn'], 'text-rotation-alignment': 'map', 'text-pitch-alignment': 'map' }, paint: { 'text-color': p.waterLabel } },
    ...(ground === 'outline' ? [] : [
      { id: 'street-names', type: 'symbol', ...base, 'source-layer': pm ? 'roads' : 'transportation_name', filter: major, minzoom: 14.2, layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': [p.sans], 'text-size': 11, 'text-letter-spacing': 0.02, 'symbol-spacing': 420 }, paint: { 'text-color': p.label, 'text-halo-color': p.halo, 'text-halo-width': 1.2 } },
      { id: 'place-names', type: 'symbol', ...base, 'source-layer': pm ? 'places' : 'place', maxzoom: 15.5, filter: pm ? ['any', ['all', oneOf('kind_detail', 'town', 'village'), ['!=', ['get', 'name'], 'Paris']], ['all', ['==', ['slice', ['get', 'name'], 0, 6], 'Porte '], ['>=', ['zoom'], 12.6]], ['all', oneOf('kind', 'macrohood', 'neighbourhood', 'borough'), ['>=', ['zoom'], 13.4]]] : ['any', oneOf('class', 'town', 'suburb'), ['all', oneOf('class', 'quarter', 'neighbourhood'), ['>=', ['zoom'], 13.4]]],
        layout: { 'text-field': ['get', 'name'], 'text-font': [p.sans], 'text-size': ['interpolate', ['linear'], ['zoom'], 10, 10, 14, 12.5], 'text-max-width': 7, 'text-padding': 14 }, paint: { 'text-color': p.label, 'text-halo-color': p.halo, 'text-halo-width': 1.4 } },
    ] as LayerSpecification[]),
  ];
  return {
    version: 8,
    sources: {
      ...(ground === 'outline' ? { communes: { type: 'geojson', data: shapes(outlines.communes, 'Polygon') }, rivers: { type: 'geojson', data: shapes(outlines.rivers, 'MultiLineString') } }
        : { ground: { type: 'vector', url: pm ? `pmtiles://${new URL(LOCAL_TILES, location.href).href}` : ONLINE_TILES } }),
      limit: { type: 'geojson', data: shapes(outlines.communes.filter((c) => c.name === 'Paris'), 'Polygon') },
      'river-names': { type: 'geojson', data: { type: 'FeatureCollection', features: RIVER.map(([name, lon, lat, turn]) => ({ type: 'Feature', properties: { name, turn }, geometry: { type: 'Point', coordinates: [lon, lat] } })) } },
    },
    light: { anchor: 'map', position: [1.3, 215, 42], color: '#ffffff', intensity: 0.42 },
    // The sky is left clear: the page behind it shows through, which is where the title of the cover stands.
    sky: { 'sky-color': 'rgba(0,0,0,0)', 'horizon-color': p.haze, 'fog-color': p.haze, 'sky-horizon-blend': 0, 'horizon-fog-blend': 1, 'fog-ground-blend': 0.2 },
    layers: [{ id: 'land', type: 'background', paint: { 'background-color': p.land } }, ...tiles, ...labels],
  };
}

const reachable = async (url: string) => {
  try { return (await fetch(url, { headers: { Range: 'bytes=0-15' }, signal: AbortSignal.timeout(4000) })).ok; } catch { return false; }
};
/** A single-page server answers a missing file with a page, so the file must also look like a map. */
export async function findGround(): Promise<Ground> {
  try {
    const r = await fetch(LOCAL_TILES, { headers: { Range: 'bytes=0-6' }, signal: AbortSignal.timeout(4000) });
    if (r.ok && (await r.text()).startsWith('PMTiles')) return 'local';
  } catch { /* try the next one */ }
  return (await reachable(ONLINE_TILES)) ? 'online' : 'outline';
}
