import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Slot, State, StateReply, Station, StationsReply } from '../src/api';
import { App } from '../classic/App';
import { TrialReport } from '../classic/Collection';

const NOW = '2026-12-28T12:00:00Z';
const slot = (i: number, over: Partial<Slot> = {}): Slot => ({ slot: new Date(Date.parse(NOW) - (8 - i) * 900_000).toISOString(), status: 'captured', collector: 'cloud', cloud: 'captured', laptop: 'missed', attempts: 1, reason: null, delay_s: 60, latency_ms: 300, rows_total: 2, rows_rejected: 0, partial: false, sha: 'abc', ...over });
const base: State = { now: NOW, origin: 'live', last_cloud_capture: '2026-12-28T11:46:00Z', last_local_capture: '2026-12-28T07:00:00Z', last_cloud_import: NOW, last_publication: '2026-12-28T11:30:00Z', published_up_to: slot(5).slot, publication_id: 1, last_build: 'published', incidents: [], first_slot: slot(0).slot, expected: 8, captured: 7, lost: 1, stale: 0, awaiting: 0, delay_p50_s: 60, delay_p95_s: 200 };
const side = (hits: number, checks: number, ranked: boolean) => ({ hits, checks, rate: checks ? hits / checks : null, hit_days: 1, days: 3, coverage: 1, ranked });
const station = (id: string, name: string, hits: number, checks: number, ranked = true): Station => ({ id, code: `C${id}`, name, lat: 48.86, lon: 2.35, expected: 30, bikes: side(hits, checks, ranked), docks: side(checks - hits, checks, ranked) });

let answers: Record<string, unknown>;
let status = 200;
const world = (state: Partial<State> = {}, stations: Station[] = [station('1', 'Église - Gare', 3, 30), station('2', 'Bastille', 15, 30), station('3', 'Quai', 0, 0, false)]) => {
  const network = { expected_slots: 30, expected_station_slots: 90, pickup_eligible: 60, pickup_empty: 18, return_eligible: 60, return_full: 42, fresh_station_coverage: 0.66 };
  const slots = [slot(3, { status: 'missed', collector: null, cloud: 'missed' }), ...[4, 5, 6].map((i) => slot(i)), slot(7, { status: 'missed', collector: null, cloud: 'awaiting_sync' })];
  answers = {
    '/api/state': { state: { ...base, ...state }, slots, collectors: [{ collector: 'cloud', active_from: slot(0).slot, known: 7, captured: 6, lost: 1, stale: 0, awaiting: 1, delay_p95_s: 90 }] } satisfies StateReply,
    '/api/stations': { network: stations.length ? network : null, stations, periods: [] } satisfies StationsReply,
    '/api/hours': { hours: [] },
    '/api/station': { trend: [] },
    '/api/collection': { slots, incidents: [], publications: [], trial: null },
  };
};

beforeEach(() => {
  history.replaceState(null, '', '/');
  status = 200;
  world();
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('scrollTo', () => {});
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const key = Object.keys(answers).find((k) => url === k || url.startsWith(`${k}?`) || url.startsWith(`${k}/`))!;
    return new Response(JSON.stringify(status === 200 ? { origin: 'live', ...(answers[key] as object) } : { error: 'database_unreachable' }), { status });
  }));
  // jsdom has no SVG geometry, which d3-zoom reads
  Object.defineProperty(SVGElement.prototype, 'viewBox', { configurable: true, value: { baseVal: { x: 0, y: 0, width: 1, height: 1 } } });
});

const names = () => within(screen.getByRole('region', { name: 'Most affected stations' })).getAllByRole('button').map((b) => b.querySelector('.name')!.textContent);

test('ranks by share, shows the denominator, and switches the problem', async () => {
  render(<App />);
  expect(await screen.findByText('30%')).toBeTruthy(); // 18 of 60
  expect(screen.getByText(/of 60 usable station checks found no bike/)).toBeTruthy();
  expect(names()).toEqual(['Bastille', 'Église - Gare']);
  expect(screen.getByText('15 of 30 checks, 1 of 3 days')).toBeTruthy();
  fireEvent.change(screen.getByRole('combobox', { name: 'Problem' }), { target: { value: 'docks' } });
  expect(screen.getByText(/usable station checks found no free dock/)).toBeTruthy();
  expect(names()).toEqual(['Église - Gare', 'Bastille']);
  expect(location.search).toBe('?problem=docks');
});

test('search ignores accents, and says when nothing matches', async () => {
  render(<App />);
  const box = await screen.findByRole('searchbox');
  fireEvent.change(box, { target: { value: 'eglise' } });
  await waitFor(() => expect(names()).toEqual(['Église - Gare']));
  fireEvent.change(box, { target: { value: 'zzz' } });
  expect(await screen.findByText('No station matches “zzz”.')).toBeTruthy();
});

test('without enough data it lists affected stations and says it is not a ranking', async () => {
  world({}, [station('1', 'Zola', 5, 6, false), station('2', 'Alma', 1, 6, false), station('4', 'Nord', 0, 6, false)]);
  render(<App />);
  const list = await screen.findByRole('region', { name: 'Affected at least once' });
  expect(within(list).getAllByRole('button').map((b) => b.querySelector('.name')!.textContent)).toEqual(['Zola', 'Alma']); // the order the server gave
  expect(within(list).getByText(/This is not a ranking/)).toBeTruthy();
});

test('the rail tells cloud, laptop and published results apart', async () => {
  render(<App />);
  const rail = await screen.findByRole('img', { name: /15-minute slots/ });
  expect(rail.getAttribute('aria-label')).toBe('Last 24 hours, 15-minute slots. Cloud: 3 of 5. Laptop: 0 of 5. Results: 2 of 5.');
  const looks = [...rail.querySelectorAll('.rail-row')].slice(0, 3).map((r) => [...r.querySelectorAll('.slot')].map((s) => s.className.replace('slot ', '')));
  expect(looks).toEqual([['idle', 'ok', 'ok', 'ok', 'wait'], Array(5).fill('idle'), ['lost', 'ok', 'ok', 'wait', 'wait']]);
});

test.each<[string, Partial<State>, RegExp]>([
  ['synthetic', { origin: 'synthetic' }, /Synthetic data\. Invented stations/],
  ['failed build', { last_build: 'failed' }, /last good results/],
  ['out of date', { last_publication: '2026-12-28T06:00:00Z' }, /out of date: published 6 hours ago/],
  ['not synced', { awaiting: 3 }, /3 recent slots count as lost for now/],
  ['incident', { incidents: [{ code: 'cloud_silent', detail: 'x', opened_at: NOW }] }, /One open incident: cloud silent/],
])('notice: %s', async (_, state, text) => {
  world(state);
  const { container } = render(<App />);
  await waitFor(() => expect(container.querySelector('.notices')?.textContent).toMatch(text));
});

test('a synthetic page never shows the live attribution, and a live page always does', async () => {
  world({ origin: 'synthetic' });
  const first = render(<App />);
  expect(await screen.findByText(/Invented station data/)).toBeTruthy();
  first.unmount();
  world();
  render(<App />);
  expect(await screen.findByText(/Station data: Vélib’ Métropole/)).toBeTruthy();
});

test('database down, nothing published, and a period that has not happened yet', async () => {
  status = 503;
  const down = render(<App />);
  expect(await screen.findByRole('heading', { name: 'The database is not running' })).toBeTruthy();
  down.unmount();
  status = 200;
  world({ published_up_to: null, publication_id: null, last_publication: null });
  const empty = render(<App />);
  expect(await screen.findByRole('heading', { name: 'No results yet' })).toBeTruthy();
  empty.unmount();
  world({}, []);
  history.replaceState(null, '', '/?when=weekend');
  render(<App />);
  expect(await screen.findByText(/No such period has passed/)).toBeTruthy();
});

test('the last answer stays visible, marked as old, when the database goes away', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    render(<App />);
    await screen.findByText('30%');
    status = 503;
    await act(() => vi.advanceTimersByTimeAsync(61_000));
    expect(await screen.findByText(/The connection was lost/)).toBeTruthy();
    expect(screen.getByText('30%')).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

test('collection page opens from the menu and lists both collectors', async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole('link', { name: 'Collection' }));
  expect(await screen.findByRole('heading', { name: 'How complete is the data?' })).toBeTruthy();
  expect(screen.getByRole('row', { name: /Cloud collector 85\.7% 6 of 7/ })).toBeTruthy();
  expect(screen.getByRole('row', { name: /Laptop collector Unknown/ })).toBeTruthy();
  expect(location.search).toBe('?view=collection');
});

test('trial report shows the verdict and the limit that broke', () => {
  render(<TrialReport live trial={{ verdict: 'FAIL', measured_at: NOW, start: NOW, end: NOW, slots: { total: 192, captured: 180, lost: 12, still_open: 0 }, checks: { coverage_percent_min: { limit: 98, measured: 93.75, met: false }, double_captures_max: { limit: 0, measured: 0, met: true } } }} />);
  expect(screen.getByText('Failed')).toBeTruthy();
  expect(screen.getByRole('row', { name: 'Slots captured, if all open ones succeed at least 98% 93.75% No' })).toBeTruthy();
});

test('data of another origin is refused with a reason, not shown', async () => {
  answers['/api/state'] = { ...(answers['/api/state'] as object), origin: 'synthetic' };
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'This address is connected to test data' })).toBeTruthy();
  expect(screen.queryByText(/Smovengo/)).toBeNull();
});
