import { useEffect, useRef, useState } from 'react';
import { DEMO, type Problem, STATIC_DEMO, type StateReply, type Station } from './api';
import type { City } from './city';
import { Glyph } from './Glyph';
import { ago, at, clock, day, n, pct } from './format';
import { CREDIT, type Ground } from './credit';
import { journey, reached } from './journey';
import { Line, STAGE_NAMES } from './Line';
import { isHit, moment } from './moment';
import type { Replay, Trend } from './replay';
import type { Page } from './route';
import { Docks } from './StationPanel';

interface Props { reply: StateReply | undefined; replay: Replay; problem: Problem; example: Station | null; trend?: Trend; city: City | null; onChapter: (i: number) => void; onPick: (id: string) => void; go: (to: Page) => void; /** The moment with the most shortages, -1 if there is none. */ peak: number; onStory?: () => void; ground: Ground | null; credit: React.ReactNode }

/** Scrolls over the map. The first screen needs no data at all, and Explore works from the first moment. */
export function Cover({ reply, replay, problem, example, trend, city, onChapter, onPick, go, peak, onStory, ground, credit }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [aim, setAim] = useState(false);
  const [chapter, setAt] = useState(0);
  useEffect(() => {
    const seen = new IntersectionObserver((all) => all.forEach((e) => { if (!e.isIntersecting) return; const c = Number((e.target as HTMLElement).dataset.chapter); setAt(c); onChapter(c); }), { root: box.current, threshold: 0.5 });
    box.current!.querySelectorAll('[data-chapter]').forEach((x) => seen.observe(x));
    return () => { seen.disconnect(); onChapter(0); };
  }, [onChapter]);
  const s = reply?.state;
  const cloud = reply?.collectors.some((c) => c.collector === 'cloud');
  const last = replay.slots[replay.latest];
  const moments = trend?.map((r) => moment(r, problem));
  const zero = moments?.findLastIndex((x) => isHit(x, problem)) ?? -1;
  const gap = moments?.findLastIndex((x) => x.kind === 'missing') ?? -1;
  // The second chapter speaks about one moment, so the clock and the map go there too, and back again unless someone has moved the clock since.
  const led = useRef(-1);
  useEffect(() => {
    if (replay.playing) return;
    if (chapter === 1 && zero >= 0) { led.current = zero; replay.go(zero); }
    else if (chapter !== 1 && led.current >= 0) { if (replay.index === led.current && peak >= 0) replay.go(peak); led.current = -1; }
  }, [chapter, zero >= 0]);
  const when = (i: number) => <button type="button" className="inline" aria-pressed={replay.index === i} onClick={() => { replay.play(false); led.current = i; replay.go(i); }}>{day(replay.slots[i]!.slot)} at {clock(replay.slots[i]!.slot)}</button>;
  const j = s && last && journey(last, s);
  const lack = problem === 'bikes' ? 'bikes' : 'free docks';
  const total = (k: 'bikes_hits' | 'bikes_checks' | 'docks_hits' | 'docks_checks') => replay.slots.reduce((a, x) => a + x[k], 0);
  const top = replay.slots[peak];
  const under = (e: React.MouseEvent) => (e.target as HTMLElement).closest('.words, button, a') ? null : city?.at(e.clientX, e.clientY) ?? null;
  return (
    <div ref={box} className="cover" tabIndex={-1} style={{ cursor: aim ? 'pointer' : undefined }} onClick={(e) => { const id = under(e); if (id) onPick(id); }} onMouseMove={(e) => { if (!city?.map.isMoving()) setAim(!!under(e)); }}>
      <section className="hero" data-chapter="0">
        <h1 className="sr">Paris, station by station.</h1>
        <div className="words">
          <p className="ask">How reliably can people find a bike, or a place to leave one?</p>
          <p className="reply">{total('bikes_checks') > 0 && <><b>{pct(total('bikes_hits'), total('bikes_checks'))}</b> of checks on this timeline found no bike, <b>{pct(total('docks_hits'), total('docks_checks'))}</b> no free dock.{top && <> At the worst moment, {day(top.slot)} at {clock(top.slot)}, <b>{pct(top[`${problem}_hits`], top[`${problem}_checks`])}</b> of stations had {problem === 'bikes' ? 'no bike' : 'no free dock'}{peak === replay.index && '. The map shows that moment'}.</>}</>}</p>
          <div className="act"><button type="button" className="go" onClick={() => go('atlas')}>Explore the atlas</button><button type="button" className="plain" onClick={onStory} disabled={!onStory}>See how it got there</button><button type="button" className="plain wide-only" onClick={() => box.current!.querySelector('[data-chapter="1"]')!.scrollIntoView({ behavior: document.documentElement.hasAttribute('data-calm') ? 'auto' : 'smooth' })}>Empty is not missing</button></div>
          <small className="credit low">{credit}</small>
        </div>
        <p className="posts"><Glyph kind="available" problem={problem} up />Station with {problem === 'bikes' ? 'bikes' : 'free docks'}<Glyph kind={problem === 'bikes' ? 'empty' : 'full'} problem={problem} up />with none<span className="wide-only">. The taller, the more docks.</span></p>
      </section>
      <section data-chapter="1">
        <div className="words">
          <h2>Empty is a fact.<br />Missing is a question.</h2>
          <p>Every 15 minutes the public feed is asked how many bikes and free docks each station has. An answer of zero counts. No answer never becomes a zero.</p>
          {example && moments && zero >= 0 && (
            <div className="versus">
              <figure><b className="figure k-empty">0</b><Docks m={moments[zero]!} capacity={trend![zero]?.capacity ?? null} /><figcaption><b>{example.name}</b>, {when(zero)}. The feed counted zero {lack}, so this raises the shortage rate.</figcaption></figure>
              {gap >= 0 && <figure><b className="figure k-missing">?</b><Docks m={moments[gap]!} capacity={trend![zero]?.capacity ?? null} /><figcaption><b>Same station</b>, {when(gap)}. No capture is on record, so the rate stays as it is and coverage goes down.</figcaption></figure>}
            </div>
          )}
          {example && <button type="button" className="go" onClick={() => onPick(example.id)}>Open this station</button>}
        </div>
      </section>
      <section data-chapter="2">
        <div className="words broad">
          <h2>Follow one capture home.</h2>
          {s && <p><b>{n(s.captured)}</b> of {n(s.expected)} due captures are on record since {at(s.first_slot)}: {pct(s.captured, s.expected)}. {s.stale > 0 && `${n(s.stale)} brought only old or repeated data. `}The feed keeps no history, so the {n(s.lost)} never made are lost{!cloud ? ', unless the cloud collector has them. None of its files has reached this computer yet' : s.awaiting ? `, except ${n(s.awaiting)} that the cloud collector may still deliver` : ''}.</p>}
          {j && last && <><p>The latest, from {clock(last.slot)}{DEMO ? '' : `, ${ago(last.slot, s.now)}`}, {reached(j) === 'dashboard' ? 'made it all the way to this page' : `stopped at ${STAGE_NAMES[reached(j)]}`}. A solid line means the database holds proof of that step.</p><Line j={j} /></>}
          <div className="act"><button type="button" className="go" onClick={() => go('pipeline')}>Open the pipeline</button><button type="button" className="plain" onClick={() => go('patterns')}>See the patterns</button></div>
        </div>
        <Credits ground={ground} live={s?.origin === 'live'} />
      </section>
    </div>
  );
}

/** The source is named only for data that came from it. Before any data is here, neither statement would be true. */
export function Credits({ ground, live }: { ground: Ground | null; live: boolean }) {
  return (
    <footer className="credits">
      <p>{STATIC_DEMO ? 'Hosted static demonstration on synthetic city data (420 invented stations, 8 simulated days). The real VélibPulse pipeline collects live data privately; its 48-hour cloud trial and 14-day validation are not yet complete.' : DEMO ? 'Invented station data in the format of the Vélib’ feed.' : live && <>Station data: Vélib’ Métropole / Smovengo, via <a href="https://transport.data.gouv.fr/datasets/velib-velos-et-bornes-disponibilite-temps-reel">transport.data.gouv.fr</a>, <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a>.</>} Map: {CREDIT[ground ?? 'outline'].map(([t, u], i) => <span key={u}>{i > 0 && ', '}<a href={u}>{t}</a></span>)}. Unofficial, not affiliated with Vélib’ Métropole. All times are Paris time unless marked UTC. {STATIC_DEMO ? <a href="https://github.com/cyrilibr/VelibPulse" target="_blank" rel="noopener noreferrer">Source &amp; docs on GitHub</a> : <><a href={DEMO ? '/' : '/demo/'}>{DEMO ? 'Go to the live record' : 'Go to the synthetic city'}</a>. <a href={`${DEMO ? '/demo' : ''}/classic/`}>Earlier dashboard</a></>}. <a href={`${import.meta.env.BASE_URL}licences.txt`}>Licences</a>.</p>
    </footer>
  );
}
