import { useEffect, useRef, useState } from 'react';
import type { Problem } from './api';
import { type City, type Mark, openCity, type View } from './city';
import type { Palette } from './ground';

interface Props {
  palette: Palette; view: View; marks?: Mark[]; problem: Problem; picked: string | null; detail: boolean; light?: boolean; risk?: Parameters<City['risk']>[0];
  onPick: (id: string) => void; onHover?: (id: string | null, at?: { x: number; y: number }) => void;
  onCity: (city: City | null) => void; onLost: () => void; onPaint?: () => void;
}

/** React owns when the map exists; city.ts owns what it draws. Leaving the page frees the graphics memory. */
export default function CityMap(props: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [city, setCity] = useState<City | null>(null);
  const now = useRef(props);
  now.current = props;
  useEffect(() => {
    let wanted = true, open: City | null = null;
    openCity(box.current!, {
      palette: props.palette, view: props.view, onPick: (id) => now.current.onPick(id), onHover: (id, at) => now.current.onHover?.(id, at),
      onLost: () => now.current.onLost(), onFirstPaint: () => wanted && now.current.onPaint?.(),
    }).then((c) => {
      if (!wanted) return c.destroy();
      open = c; setCity(c); now.current.onCity(c);
      if (import.meta.env.DEV) Object.assign(window, { city: c });
    }).catch((e) => { if (wanted) { console.warn('The map could not start:', e); now.current.onLost(); } });
    return () => { wanted = false; open?.destroy(); now.current.onCity(null); };
  }, []); // the palette and first view never change while mounted

  const { marks, problem, picked, detail, light = false, risk = null } = props;
  useEffect(() => { if (marks) city?.show(marks, problem); }, [city, marks, problem]);
  useEffect(() => city?.select(picked), [city, picked]);
  useEffect(() => city?.detail(detail), [city, detail]);
  useEffect(() => city?.risk(risk), [city, risk]);
  useEffect(() => city?.light(light), [city, light]);
  return <div ref={box} className="city" />;
}
