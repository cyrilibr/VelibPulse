import { useEffect, useState } from 'react';
import { type StateReply, useApi } from '../src/api';
import { Collection } from './Collection';
import { ago, at } from '../src/format';
import { Stations } from './Stations';

/** The address holds every choice, so a view can be reloaded or sent to someone. */
export function useParams(): [URLSearchParams, (changes: Record<string, string | null>) => void] {
  const [params, setParams] = useState(() => new URLSearchParams(location.search));
  useEffect(() => {
    const back = () => setParams(new URLSearchParams(location.search));
    addEventListener('popstate', back);
    return () => removeEventListener('popstate', back);
  }, []);
  return [params, (changes) => {
    const next = new URLSearchParams(location.search);
    for (const [k, v] of Object.entries(changes)) v === null ? next.delete(k) : next.set(k, v);
    const url = next.size ? `?${next}` : location.pathname;
    'view' in changes ? history.pushState(null, '', url) : history.replaceState(null, '', url);
    setParams(next);
  }];
}

export function App() {
  const [params, set] = useParams();
  const [minute, setMinute] = useState(0);
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === 'visible' && setMinute((m) => m + 1), 60_000);
    return () => clearInterval(t);
  }, []);
  const { data, error } = useApi<StateReply>('/api/state', minute);
  const view = params.get('view') === 'collection' ? 'collection' : 'stations';
  const link = (to: string, text: string) => (
    <a href={to === 'stations' ? './' : '?view=collection'} aria-current={view === to ? 'page' : undefined}
      onClick={(e) => { if (!e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); set({ view: to === 'stations' ? null : to }); scrollTo(0, 0); } }}>{text}</a>
  );
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <strong className="mark">VélibPulse</strong>
        <nav aria-label="Pages">{link('stations', 'Stations')}{link('collection', 'Collection')}</nav>
        <span className="unofficial">Unofficial analysis, not affiliated with Vélib’ Métropole</span>
      </header>
      {data && <Notices reply={data} offline={error} />}
      <main id="main" tabIndex={-1}>
        {!data && !error && <p className="wait-text" role="status">Loading…</p>}
        {!data && error && <Unreachable error={error} />}
        {data && (view === 'collection' ? <Collection reply={data} /> : <Stations reply={data} params={params} set={set} />)}
      </main>
      <footer>{data && <Attribution live={data.state.origin === 'live'} />}</footer>
    </>
  );
}

function Unreachable({ error }: { error: string }) {
  const db = error === 'database_unreachable';
  if (error === 'not_live') return <section className="empty"><h1>This address is connected to test data</h1><p>Nothing is shown in its place. VELIBPULSE_READER_DSN in the .env file must name the live database.</p></section>;
  return (
    <section className="empty">
      <h1>{db ? 'The database is not running' : 'The dashboard server is not answering'}</h1>
      <p>Your data is safe on disk. In PowerShell, from the project folder, run:</p>
      <pre><code>{db ? '.\\scripts\\stack.ps1 start' : '.\\scripts\\stack.ps1 dashboard'}</code></pre>
      <p>This page checks again every minute.</p>
    </section>
  );
}

/** What kind of data this is and how far to trust it, before any number. */
export function Notices({ reply: { state: s }, offline }: { reply: StateReply; offline?: string }) {
  const notes: [string, React.ReactNode][] = [];
  if (offline) notes.push(['bad', <>The connection was lost. This page shows what it had loaded before, at {at(s.now)}.</>]);
  if (s.origin && s.origin !== 'live') notes.push(['demo', <><strong>{s.origin === 'synthetic' ? 'Synthetic' : 'Test'} data.</strong> Invented stations and numbers for demonstration. Nothing here describes Paris.</>]);
  if (s.last_build === 'failed') notes.push(['bad', <>The latest build failed its checks. You see the last good results, published {at(s.last_publication)}.</>]);
  else if (s.origin === 'live' && s.last_publication && Date.parse(s.now) - Date.parse(s.last_publication) > 2 * 3600_000)
    notes.push(['warn', <>These results are out of date: published {ago(s.last_publication, s.now)}. Start the stack to update them.</>]);
  if (s.awaiting > 0) notes.push(['warn', <>{s.awaiting} recent slots count as lost for now. The cloud collector may have them; they are not on this computer yet.</>]);
  if (s.incidents.length) notes.push(['warn', <>{s.incidents.length === 1 ? 'One open incident' : `${s.incidents.length} open incidents`}: {s.incidents.map((i) => i.code.replaceAll('_', ' ')).join(', ')}. Details are under Collection.</>]);
  if (!notes.length) return null;
  return <div className="notices" role="status">{notes.map(([kind, text], i) => <p key={i} className={kind}>{text}</p>)}</div>;
}

export function Attribution({ live }: { live: boolean }) {
  return (
    <>
      <p>
        {live ? <>Station data: Vélib’ Métropole / Smovengo, via <a href="https://transport.data.gouv.fr/datasets/velib-velos-et-bornes-disponibilite-temps-reel">transport.data.gouv.fr</a>, <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a>.</> : <>Invented station data in the format of the Vélib’ Métropole feed.</>}{' '}
        Rivers © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, ODbL. Communes: <a href="https://geo.api.gouv.fr/">geo.api.gouv.fr</a>, Licence Ouverte 2.0.
      </p>
      <p>All times are Paris time unless marked UTC.</p>
    </>
  );
}
