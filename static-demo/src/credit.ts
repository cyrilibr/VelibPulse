/** Where the ground comes from, best first. All three draw with the same palette. */
export type Ground = 'local' | 'online' | 'outline';
export const CREDIT: Record<Ground, [string, string][]> = {
  local: [['© OpenStreetMap contributors', 'https://www.openstreetmap.org/copyright'], ['Protomaps', 'https://protomaps.com']],
  online: [['© OpenStreetMap contributors', 'https://www.openstreetmap.org/copyright'], ['OpenMapTiles', 'https://openmaptiles.org'], ['OpenFreeMap', 'https://openfreemap.org']],
  outline: [['© OpenStreetMap contributors', 'https://www.openstreetmap.org/copyright'], ['geo.api.gouv.fr', 'https://geo.api.gouv.fr']],
};
