import { useCallback, useEffect, useRef, useState } from 'react';

export type Page = 'cover' | 'atlas' | 'patterns' | 'pipeline';
export type Change = (changes: Record<string, string | null>, how?: 'push' | 'replace') => void;
const PAGES: string[] = ['cover', 'atlas', 'patterns', 'pipeline'];

export const pageOf = (p: URLSearchParams): Page => {
  const view = p.get('view');
  return view && PAGES.includes(view) ? (view as Page) : p.has('station') ? 'atlas' : 'cover';
};
/** 2026-11-09T17:45Z: a slot as it appears in the address. */
export const short = (slot: string) => `${new Date(slot).toISOString().slice(0, 16)}Z`;

/** The address holds every choice, so any view can be reloaded, sent, or left with the back button. */
export function useRoute(): [URLSearchParams, Page, Change] {
  const [params, setParams] = useState(() => new URLSearchParams(location.search));
  useEffect(() => {
    const back = () => setParams(new URLSearchParams(location.search));
    addEventListener('popstate', back);
    return () => removeEventListener('popstate', back);
  }, []);
  const change = useCallback<Change>((changes, how = 'push') => {
    const next = new URLSearchParams(location.search);
    for (const [k, v] of Object.entries(changes)) v === null ? next.delete(k) : next.set(k, v);
    if (`${next}` === `${new URLSearchParams(location.search)}`) return;
    history[how === 'push' ? 'pushState' : 'replaceState'](null, '', next.size ? `?${next}`.replaceAll('%3A', ':').replaceAll('%2C', ',') : location.pathname);
    setParams(next);
  }, []);
  return [params, pageOf(params), change];
}

/** A moment that also stands in the address: the screen follows at once, the address when the hand rests.
 *  Our own writing is not read back. That would undo whatever was chosen in the meantime. */
export function useChoice(asked: string | null, write: ((value: string) => void) | undefined) {
  const [value, choose] = useState(asked), own = useRef<string | null>(null);
  useEffect(() => { const mine = asked !== null && asked === own.current; own.current = null; if (!mine) choose(asked); }, [asked]);
  useEffect(() => {
    if (!value || value === asked || !write) return;
    const t = setTimeout(() => { own.current = value; write(value); }, 250);
    return () => clearTimeout(t);
  }, [value, asked, write]);
  return [value, choose] as const;
}
