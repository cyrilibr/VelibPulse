import { Fragment, lazy, type ReactNode, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEMO, type Problem, type ReplaySlot, STATIC_DEMO, type StateReply, type StationsReply, useApi } from './api';
import { Atlas, type Scope } from './Atlas';
import type { City, Mark, View } from './city';
import { calmBefore, type Change, change, suggest, worst } from './compare';
import { Cover } from './Cover';
import { ago, at, clock, day } from './format';
import { CREDIT, type Ground } from './credit';
import { Mark as Wheel } from './Mark';
import { explain, type Kind, moment } from './moment';
import { indexOf, type Rows, useHistory, useReplay, useThen } from './replay';
import { type Page, short, useRoute } from './route';
import { Seam } from './Seam';
import { StationPanel } from './StationPanel';
import { cover, MIDNIGHT, north, phone, room } from './theme';
import { Thread } from './Thread';

const CityMap = lazy(() => import('./CityMap'));
const FlatMap = lazy(() => import('./FlatMap').then((x) => ({ default: x.FlatMap })));
const Patterns = lazy(() => import('./Patterns'));
const Pipeline = lazy(() => import('./Pipeline'));

/** Two choices that belong to this computer, not to the address. */
function useSaved(key: string): [boolean, (on: boolean) => void] {
  const [on, set] = useState(() => { try { return localStorage.getItem(key) === '1'; } catch { return false; } });
  return [on, (v) => { set(v); try { localStorage.setItem(key, v ? '1' : '0'); } catch { /* private window: lasts until reload */ } }];
}

export function App() {
  const [params, page, set] = useRoute();
  const [minute, setMinute] = useState(0);
  useEffect(() => {
    if (STATIC_DEMO) return;
    const t = setInterval(() => document.visibilityState === 'visible' && setMinute((x) => x + 1), 60_000);
    return () => clearInterval(t);
  }, []);
  const { data: reply, error } = useApi<StateReply>('/api/state', minute);
  const version = reply?.state.publication_id ?? null;
  const problem: Problem = params.get('problem') === 'docks' ? 'docks' : 'bikes';
  const { data: all, error: noStations } = useApi<StationsReply>(version === null ? null : '/api/stations?period=all', version);
  const onSettle = useCallback((t: string) => set({ t: short(t) }, 'replace'), [set]);
  // The cover opens on the hour that answers its question: the one with the most empty stations.
  const rest = useMemo(() => (page === 'cover' ? (slots: ReplaySlot[]) => worst(slots, problem) : undefined), [page, problem]);
  const replay = useReplay(version, params.get('t'), onSettle, rest);
  const here: Record<string, string> = page === 'cover' && replay.slot ? { t: short(replay.slot.slot) } : {}; // whoever leaves the cover keeps the moment it showed

  const [quiet, setQuiet] = useSaved('velibpulse-calm');
  const [light, setLight] = useSaved('velibpulse-light');
  const calm = quiet || matchMedia('(prefers-reduced-motion: reduce)').matches;
  useEffect(() => { document.documentElement.toggleAttribute('data-calm', calm); }, [calm]);

  const stations = useMemo(() => all?.stations ?? [], [all]);
  const picked = params.get('station');
  const station = stations.find((s) => s.id === picked) ?? null;
  // The cover explains itself with a real station: the one seen without a bike most often, in the centre if there is one.
  const example = useMemo(() => {
    const first = (all: typeof stations) => all.reduce<(typeof stations)[number] | null>((a, s) => (s[problem].hits > (a?.[problem].hits ?? 0) ? s : a), null);
    return first(stations.filter((s) => Math.hypot((s.lon - 2.345) * 73, (s.lat - 48.86) * 111) < 3)) ?? first(stations);
  }, [stations, problem]);
  const [chapter, setChapter] = useState(0);
  const focus = page === 'cover' ? example : station;
  const past = useHistory(focus?.id ?? null, version, replay.slots);
  const [hidden, setHidden] = useState<Kind[]>([]);
  const [up, setUp] = useState(false);
  const [risk, setRisk] = useState(false);

  // --- one moment, or two ------------------------------------------------------------------------------------------
  const asked = params.get('vs');
  const [vs, setVs] = useState(asked);
  useEffect(() => setVs(asked), [asked]);
  useEffect(() => { // like the clock: the map follows at once, the address when the hand rests
    if (!vs || !asked || vs === asked) return;
    const t = setTimeout(() => set({ vs }, 'replace'), 250);
    return () => clearTimeout(t);
  }, [vs, asked, set]);
  const then = page === 'atlas' && asked ? indexOf(replay.slots, vs) : -1;
  const was = useThen(version, replay.slots, then);
  const scope: Scope = then >= 0 ? 'two' : risk ? 'all' : 'now';
  const [group, setGroup] = useState<Change | null>(null);
  const [point, setPoint] = useState<Kind | Change | null>(null); // what the pointer rests on in the legend
  const compare = useCallback(() => { setRisk(false); setGroup(null); const i = suggest(replay.slots, replay.index); if (i >= 0) set({ view: 'atlas', vs: short(replay.slots[i]!.slot) }); }, [replay.slots, replay.index, set]);
  const peak = useMemo(() => worst(replay.slots, problem), [replay.slots, problem]);
  const story = () => { const from = calmBefore(replay.slots, peak, problem); setRisk(false); setGroup(null); set({ view: 'atlas', t: short(replay.slots[peak]!.slot), vs: short(replay.slots[from]!.slot) }); };
  const setScope = (k: Scope) => { setPoint(null); if (k === 'two') { if (then < 0) compare(); return; } setRisk(k === 'all'); setGroup(null); set({ vs: null }); };

  const marks = useMemo<Mark[] | undefined>(() => {
    if (!all || !replay.rows) return undefined;
    const read = (rows: Rows, id: string) => { const r = rows.get(id); return moment(r && { bikes: r[1], docks: r[2], mechanical: r[3], ebike: r[4], state: r[5], accepts_returns: r[6] }, problem); };
    return stations.map((s) => ({ id: s.id, name: s.name, lon: s.lon, lat: s.lat, m: read(replay.rows!, s.id), was: then >= 0 && was?.rows ? read(was.rows, s.id) : undefined }));
  }, [all, stations, replay.rows, was?.rows, then >= 0, problem]);
  // Weight never hides anything: it lets a group step forward while the rest stays visible behind it.
  const onMap = useMemo(() => {
    const two = then >= 0, chosen = point ?? (two ? group : null);
    if (two && !was) return undefined; // still loading: the map keeps its picture, and no station is drawn as not captured
    if (!two && !hidden.length && !chosen) return marks;
    return marks?.filter((s) => two || !hidden.includes(s.m.kind) || s.id === picked).map((s) => {
      const c = two && s.was ? change(s.was, s.m, problem) : s.m.kind;
      return { ...s, weight: chosen ? (c === chosen ? 1 : s.id === picked ? 0.6 : 0.13) : two && c === 'still' ? 0.7 : two && c === 'fine' ? (up ? 0.6 : 0.45) : 1 };
    });
  }, [marks, hidden, picked, then >= 0, !was, group, point, problem, up]);
  const rates = useMemo(() => (page === 'atlas' && scope === 'all' && stations.some((s) => s[problem].ranked) ? stations.map((s) => ({ id: s.id, lon: s.lon, lat: s.lat, rate: s[problem].ranked ? s[problem].hits / s[problem].checks : null })) : null), [page, scope, stations, problem]);

  // --- the camera -------------------------------------------------------------------------------------------------
  const [city, setCity] = useState<City | null>(null);
  const [painted, setPainted] = useState(false);
  const [ground, setGround] = useState<Ground | null>(null);
  const [lost, setLost] = useState(false);
  const before = useRef<{ page: Page | null; station: string | null }>({ page: null, station: null });
  const look = (v: View, ms: number) => city?.look(v, calm ? 0 : ms);
  const home = (ms: number) => look({ ...north(!!station), ...(up ? { pitch: 58, bearing: 24 } : {}) }, ms);
  useEffect(() => {
    if (!city) { before.current = { page: null, station: null }; return; }
    const was = before.current;
    before.current = { page, station: station?.id ?? null };
    const opening = was.page === null;
    if (page === 'cover') {
      if (opening) return;
      look(chapter === 1 && example ? { center: [example.lon, example.lat], zoom: 14.9, pitch: 60, bearing: 40, padding: phone() ? { bottom: innerHeight * 0.45 } : { left: innerWidth * 0.45, top: innerHeight * 0.2 } } : cover(), 1300);
    } else if (page === 'atlas' && station && (was.station !== station.id || opening)) {
      look({ center: [station.lon, station.lat], zoom: Math.max(14.2, was.page === 'atlas' ? city.map.getZoom() : 0), padding: room(true), ...(up ? { pitch: 58, bearing: 24 } : {}) }, opening ? 0 : 850);
    } else if (page === 'atlas' && (was.page === 'cover' || opening)) home(opening ? 0 : 900);
  }, [city, page, chapter, station?.id, example?.id]);
  const tilt = (on: boolean) => { setUp(on); if (city) look({ center: city.map.getCenter().toArray(), zoom: on ? Math.max(12.8, city.map.getZoom()) : city.map.getZoom(), padding: room(!!station), pitch: on ? 58 : 0, bearing: on ? 24 : 0 }, 700); };

  // The title stands in the sky behind the map. Going in lays the camera flat, so the ground rises over it.
  const [sky, setSky] = useState(page === 'cover');
  useEffect(() => { if (page === 'cover') { setSky(true); return; } const t = setTimeout(() => setSky(false), calm ? 0 : 1000); return () => clearTimeout(t); }, [page, calm]);

  // Some graphics drivers stall for up to half a second when a page paints only now and then. While a hand is at work, one point keeps painting (`.awake`).
  useEffect(() => {
    let t = 0;
    const root = document.documentElement, rest = () => root.classList.remove('stir'), stir = (e: Event) => { if (e instanceof PointerEvent && e.type === 'pointermove' && !e.buttons) return; root.classList.add('stir'); clearTimeout(t); t = window.setTimeout(rest, 2000); };
    const on = ['pointerdown', 'pointermove', 'keydown'] as const;
    on.forEach((x) => addEventListener(x, stir, { passive: true, capture: true }));
    return () => { clearTimeout(t); rest(); on.forEach((x) => removeEventListener(x, stir, { capture: true })); };
  }, []);

  // --- moving around ----------------------------------------------------------------------------------------------
  const opener = useRef<Element | null>(null);
  const pick = useCallback((id: string) => { opener.current = document.activeElement; set({ view: 'atlas', station: id, ...here }); }, [set, here.t]);
  const leave = () => {
    set({ view: 'atlas', station: null });
    const last = opener.current, back = last instanceof HTMLElement && last.checkVisibility() && last !== document.body ? last : document.querySelector<HTMLElement>(phone() ? '.fold' : '#find');
    back?.focus({ preventScroll: true });
  };
  useEffect(() => { if (station && page === 'atlas') document.querySelector<HTMLElement>('.station h2')?.focus({ preventScroll: true }); }, [station?.id, page]);
  useEffect(() => {
    const names: Record<Page, string> = { cover: 'Paris, station by station', atlas: station?.name ?? 'Atlas', patterns: 'Patterns', pipeline: 'Pipeline' };
    document.title = `${names[page]}${DEMO ? ', synthetic city' : ''} | VélibPulse`;
  }, [page, station?.name]);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (page !== 'cover' && !station) document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true });
  }, [page]);

  useEffect(() => { // the other pages are fetched once the map stands, so that opening them shows no empty screen
    if (!painted && !lost) return;
    const t = setTimeout(() => { import('./Patterns').catch(() => {}); import('./Pipeline').catch(() => {}); }, 1200);
    return () => clearTimeout(t);
  }, [painted, lost]);

  const mapped = page === 'cover' || page === 'atlas';
  const link = (to: Page, text: ReactNode, flag = 0) => {
    const next = new URLSearchParams(params);
    to === 'cover' ? next.delete('view') : next.set('view', to);
    if (to === 'cover') next.delete('station');
    if (here.t) next.set('t', here.t);
    return <a href={next.size ? `?${next}` : location.pathname} aria-current={page === to ? 'page' : undefined} onClick={(e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); set(to === 'cover' ? { view: null, station: null } : { view: to, ...here }); }}>{text}{flag > 0 && <i className="flag" title={`${flag} open ${flag === 1 ? 'incident' : 'incidents'}`}>{flag}<span className="sr"> open {flag === 1 ? 'incident' : 'incidents'}</span></i>}</a>;
  };
  const start = useMemo(() => (page === 'cover' ? cover() : north(!!station)), [mapped]); // read once, when the map is built
  const credit = CREDIT[ground ?? 'outline'].map(([t, u], i) => <Fragment key={u}>{i > 0 && ', '}<a href={u}>{t}</a></Fragment>);
  const tip = useRef<HTMLDivElement>(null);
  useEffect(() => { const f = (e: KeyboardEvent) => { if (e.key === 'Escape' && tip.current) tip.current.hidden = true; }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, []);
  useEffect(() => { if (city) city.map.getCanvas().tabIndex = page === 'atlas' ? 0 : -1; }, [city, page]); // under the cover it cannot be used
  const hover = useCallback((id: string | null, p?: { x: number; y: number }) => {
    const box = tip.current; // moved by hand, because it follows the pointer
    if (!box) return;
    const s = id && marks?.find((x) => x.id === id);
    box.hidden = !s || !p;
    if (!s || !p) return;
    const old = then >= 0 && !!s.was && !!city?.early(p.x), m = old ? s.was! : s.m, slot = replay.slots[old ? then : replay.index]; // what is drawn under the pointer, not what is selected
    box.replaceChildren(Object.assign(document.createElement('b'), { textContent: s.name }), `${slot ? `${day(slot.slot)}, ${clock(slot.slot)}. ` : ''}${explain(m, slot, problem).title}${m.bikes === null ? '' : `. ${m.bikes} ${m.bikes === 1 ? 'bike' : 'bikes'}, ${m.docks} free ${m.docks === 1 ? 'dock' : 'docks'}`}`);
    box.style.transform = `translate(${Math.min(p.x, innerWidth - 300)}px, ${p.y}px)`;
  }, [marks, city, then, replay.slots, replay.index, problem]);

  return (
    <div className={`app on-${page}${station && page === 'atlas' ? ' has-station' : ''}${scope === 'two' ? ' is-two' : ''} p-${problem}${DEMO ? ' demo' : ''}`}>
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <span className="mark">{link('cover', <><Wheel slots={replay.slots} /><span>VélibPulse</span></>)}</span>
        <nav aria-label="Pages">{link('atlas', 'Atlas')}{link('patterns', 'Patterns')}{link('pipeline', 'Pipeline', reply?.state.incidents.length)}</nav>
        <Mode reply={reply} />
      </header>

      {mapped && (
        <div className="ground">
          {sky && <><div className="sky" /><div className="sky title" aria-hidden="true" data-off={chapter === 2 || undefined}><span>Paris, <br />station by station.</span></div></>}
          {!painted && !lost && page === 'cover' && <picture className="poster"><source media="(max-width: 760px)" srcSet={`${import.meta.env.BASE_URL}poster-phone.webp`} /><img src={`${import.meta.env.BASE_URL}poster.webp`} alt="" /></picture>}
          {lost ? <Suspense><FlatMap marks={onMap} problem={problem} picked={station?.id ?? null} onPick={pick} /></Suspense> : (
            <Suspense>
              <CityMap palette={MIDNIGHT} view={start} marks={onMap} problem={problem} risk={rates} light={light}
                picked={page === 'cover' ? (chapter === 1 ? example?.id ?? null : null) : station?.id ?? null} detail={(page === 'cover' || up) && !light}
                onPick={pick} onHover={hover} onCity={(c) => { setCity(c); setGround(c?.ground ?? null); if (!c) setPainted(false); }} onLost={() => setLost(true)} onPaint={() => setPainted(true)} />
            </Suspense>
          )}
          {then >= 0 && !lost && replay.slot && <Seam city={city} ready={!!city && !!was} then={replay.slots[then]!} now={replay.slot} problem={problem} station={!!station} calm={calm} />}
          <div ref={tip} className="tip" hidden />
          <small className="credit">{credit}</small>
        </div>
      )}

      <main id="main" tabIndex={-1}>
        {!reply && error ? <Unreachable error={error} />
          : reply && version === null ? <Nothing reply={reply} />
          : page === 'cover' ? <Cover credit={credit} reply={reply} replay={replay} problem={problem} example={example} trend={past.trend} city={city} onChapter={setChapter} onPick={pick} go={(to) => set({ view: to, ...here })} peak={peak} onStory={peak >= 0 && calmBefore(replay.slots, peak, problem) >= 0 ? story : undefined} ground={ground} />
          : page === 'atlas' ? (
            <>
              <Atlas late={before.current.page === 'cover'} stations={stations} marks={marks} problem={problem} hidden={hidden} setHidden={setHidden} picked={station?.id ?? null} onPick={pick} setProblem={(p) => set({ problem: p === 'bikes' ? null : p }, 'replace')}
                scope={scope} setScope={setScope} group={group} setGroup={setGroup} point={setPoint} slots={replay.slots} index={replay.index} then={then} setThen={(i) => setVs(short(replay.slots[i]!.slot))}
                city={city} flat={lost} up={up} tilt={tilt} home={() => home(700)} light={light} setLight={setLight} calm={quiet} setCalm={setQuiet} loading={!marks && !replay.error && !noStations} />
              {station && <StationPanel key={station.id} selected={{ station, trend: past.trend, error: past.error }} replay={replay} then={then} marks={marks} onPick={pick} problem={problem} onClose={leave} onTrace={() => set({ view: 'pipeline' })}
                onCompare={() => set({ view: 'patterns', compare: [...new Set([...(params.get('compare')?.split(',') ?? []), station.id])].filter(Boolean).slice(-3).join(',') })} />}
            </>
          ) : reply && (
            <Suspense fallback={<p className="quiet wait">Loading…</p>}>
              {page === 'patterns' ? <Patterns reply={reply} replay={replay} problem={problem} params={params} set={set} stations={stations} onPick={pick} onRecord={() => { setRisk(true); set({ view: 'atlas', station: null, vs: null }); }} /> : <Pipeline reply={reply} replay={replay} station={station} minute={minute} />}
            </Suspense>
          )}
      </main>

      {reply && <Notices reply={reply} offline={error} replay={replay.error ?? was?.error ?? noStations} lateLink={lateLink(params.get('t'), replay.slots) ?? lateLink(asked, replay.slots)} noStation={!!picked && stations.length > 0 && !station} lost={lost} ground={mapped ? ground : null} />}
      {version !== null && <Thread replay={replay} problem={problem} compact={page === 'cover'} now={reply?.state.now} then={then >= 0 ? { index: then, go: (i) => setVs(short(replay.slots[i]!.slot)) } : null}
        station={page === 'cover' ? (chapter === 1 && example && past.trend ? { name: example.name, trend: past.trend } : null) : page === 'atlas' && station && past.trend ? { name: station.name, trend: past.trend } : null} />}
    </div>
  );
}

const lateLink = (t: string | null, slots: { slot: string }[]) => (t && slots.length && !slots.some((s) => Date.parse(s.slot) === Date.parse(t)) ? t : null);

/** Always says which data this is. Switching is a full page load, so nothing in memory can cross over. */
function Mode({ reply }: { reply?: StateReply }) {
  const s = reply?.state;
  const last = s && [s.last_cloud_capture, s.last_local_capture].filter((x) => x !== null).sort().at(-1);
  return (
    <div className="mode">
      {STATIC_DEMO ? (
        <>
          <p><b>Synthetic city</b><span>, hosted static demo — every number invented</span><i>Invented data</i></p>
          <a href="https://github.com/cyrilibr/VelibPulse" target="_blank" rel="noopener noreferrer">GitHub repo</a>
        </>
      ) : (
        <>
          {DEMO ? <p><b>Synthetic city</b><span>, every number invented</span><i>Invented data</i></p> : s && s.origin !== 'live' ? <p><b>Test data</b><span>, not from Paris</span><i>Test data</i></p> : s && <p><b>Live record</b><span>, last capture {ago(last ?? null, s.now)}</span><i>Live record</i></p>}
          <a href={DEMO ? '/' : '/demo/'}>{DEMO ? 'Live data' : 'Synthetic city'}</a>
        </>
      )}
    </div>
  );
}

function Notices({ reply: { state: s }, offline, replay, lateLink: late, noStation, lost, ground }: { reply: StateReply; offline?: string; replay?: string; lateLink: string | null; noStation: boolean; lost: boolean; ground: Ground | null }) {
  const [closed, setClosed] = useState<string[]>([]);
  const notes: string[] = [];
  if (offline) notes.push(`The connection was lost. This is what had loaded by ${clock(s.now)}.`);
  else if (replay) notes.push('Part of this page could not be loaded. It tries again by itself; you can also choose another moment.');
  if (s.last_build === 'failed') notes.push(`The latest build failed its checks. These are the last good results, from ${at(s.last_publication)}.`);
  else if (s.origin === 'live' && s.last_publication && Date.parse(s.now) - Date.parse(s.last_publication) > 2 * 3600_000) notes.push(`Results were published ${ago(s.last_publication, s.now)} and are out of date.`);
  if (late) notes.push(`${at(late)} is not in the last 7 published days. The latest capture is shown.`);
  if (noStation) notes.push('The station in this address is not in the published data.');
  if (lost) notes.push('This browser could not draw the full map, so a simplified one is shown. Everything else works.');
  else if (ground === 'outline') notes.push('Street maps are unavailable, so only rivers and town limits are drawn.');
  const open = notes.filter((x) => !closed.includes(x));
  return <div className="notices" role="status">{open.map((x) => <p key={x}>{x} <button type="button" onClick={() => setClosed([...closed, x])}>Dismiss</button></p>)}</div>;
}

function Unreachable({ error }: { error: string }) {
  const known: Record<string, [string, string]> = {
    database_unreachable: ['The database is not running', '.\\scripts\\stack.ps1 start'],
    not_a_demo: ['There is no synthetic city yet', '.\\scripts\\stack.ps1 demo'],
  };
  const [title, command] = known[error] ?? (DEMO && error !== 'server_unreachable' ? known.not_a_demo! : ['The dashboard server is not answering', '.\\scripts\\stack.ps1 dashboard']);
  return <section className="halt"><h1>{title}</h1><p>{DEMO ? 'Nothing is shown in its place.' : 'What was collected is safe on disk.'} From the project folder, run:</p><pre><code>{command}</code></pre><p>This page checks again every minute.</p></section>;
}
function Nothing({ reply: { state: s } }: { reply: StateReply }) {
  return <section className="halt"><h1>Nothing is published yet</h1><p>{s.captured} of {s.expected} due captures are in. Results appear after the next hourly build, or now if you run:</p><pre><code>{'.\\scripts\\stack.ps1 sync'}</code></pre></section>;
}
