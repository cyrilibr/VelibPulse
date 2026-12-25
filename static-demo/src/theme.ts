import type { View } from './city';
import type { Palette } from './ground';

/** Midnight on the Seine. Chartreuse always means a bike or a free dock, coral always means the lack of one. */
export const MIDNIGHT: Palette = {
  land: '#171d23', water: '#1b5577', shore: '#3f8db5', green: '#1c2a26', building: '#272c30', roof: '#8f8671', minor: '#222a31', major: '#2f3942', grand: '#4a5661', rail: '#2c363e', limit: '#8b8674',
  label: '#9fabb1', halo: '#10161b', waterLabel: '#a5d2ea', haze: '#2f3e4a', ok: '#c9e265', alert: '#ff7a66', mute: '#7d8b95', ink: '#f1ecdf',
  serif: 'Imbue Variable', sans: 'Archivo Variable', buildingOpacity: 0.55,
};
/** Never, up to 10%, 10 to 25%, 25 to 50%, over 50%. One hue, from the ground up to coral. */
export const RAMP = ['#5d6a72', '#8f5f5c', '#b96a5e', '#e0735f', '#ff9a86'];
export const phone = () => matchMedia('(max-width: 760px)').matches;
/** North up, the whole city. */
export const NORTH: View = { center: [2.343, 48.8605], zoom: 12.1, pitch: 0, bearing: 0 };

/** The cover looks up the river over the two islands, low enough for the horizon to leave a sky for the title and far enough right for the words. */
export const cover = (): View => innerHeight > innerWidth
  ? { center: phone() ? [2.338, 48.8595] : [2.343, 48.857], zoom: phone() ? 13.5 : 13.6, pitch: 72, bearing: 118, padding: { top: innerHeight * (phone() ? 0.49 : 0.55) } }
  : { center: [2.3465, 48.8555], zoom: innerHeight < 780 ? 13.45 : 13.7, pitch: 70, bearing: 118, padding: { top: innerHeight * 0.68, left: innerWidth * 0.3 } };
/** Room for the panels, so that the middle of the map is the middle of what can be seen. */
export const room = (station: boolean) => {
  if (innerHeight <= 520) return { left: 0, right: 0, top: 0, bottom: 0 }; // read like a page: nothing lies on the map
  if (phone()) return { left: 0, right: 0, top: station ? 110 : 150, bottom: station ? 570 : 170 };
  const k = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16; // the panels grow with the type
  if (station && innerWidth <= 1000) return { left: 300 * k, right: 0, top: 50 * k, bottom: 120 * k + innerHeight * 0.4 }; // the panel comes from below
  return { left: 300 * k, right: station ? 410 * k : 0, top: 50 * k, bottom: 120 * k };
};
/** North up, as much of the city as the free part of the window can hold. */
export const north = (station: boolean): View => {
  const r = room(station), fit = Math.min((innerWidth - r.left - r.right) / 1300, (innerHeight - r.top - r.bottom) / 720);
  return { ...NORTH, zoom: Math.max(10.9, Math.min(12.4, NORTH.zoom + Math.log2(fit))), padding: r };
};
