import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { get, useApi } from '../src/api';

afterEach(() => vi.unstubAllGlobals());

it('treats an answer that is cut off as an error, never as data', async () => {
  vi.stubGlobal('fetch', async () => new Response('{"origin":"live","trend":[{"slo', { status: 200 }));
  await expect(get('/api/station/1')).rejects.toThrow('server_unreachable');
});

it('drops an answer that is cancelled while its body is still arriving', async () => {
  const stop = new AbortController(), reading = vi.fn();
  vi.stubGlobal('fetch', async () => ({ ok: true, json: () => new Promise((_, fail) => { reading(); stop.signal.addEventListener('abort', () => fail(new DOMException('cancelled', 'AbortError'))); }) }));
  const answer = get('/api/station/1', stop.signal);
  await waitFor(() => expect(reading).toHaveBeenCalled()); stop.abort();
  await expect(answer).rejects.toMatchObject({ name: 'AbortError' });
});

it('never shows the answer for one address under another', async () => {
  const release: Record<string, () => void> = {};
  vi.stubGlobal('fetch', (url: string) => new Promise((done) => { release[url] = () => done(new Response(JSON.stringify({ origin: 'live', name: url }))); }));
  const { result, rerender } = renderHook(({ url }) => useApi<{ name: string }>(url), { initialProps: { url: '/a' } });
  await act(async () => release['/a']!());
  await waitFor(() => expect(result.current.data?.name).toBe('/a'));
  rerender({ url: '/b' });
  expect(result.current).toEqual({ loading: true });
  await act(async () => release['/b']!());
  await waitFor(() => expect(result.current.data?.name).toBe('/b'));
});

it('keeps the last good answer of the same address while a newer one loads', async () => {
  let n = 0;
  vi.stubGlobal('fetch', async () => (++n === 1 ? new Response('{"origin":"live","name":"first"}') : new Response('{"error":"database_unreachable"}', { status: 503 })));
  const { result, rerender } = renderHook(({ v }) => useApi<{ name: string }>('/a', v), { initialProps: { v: 1 } });
  await waitFor(() => expect(result.current.data?.name).toBe('first'));
  rerender({ v: 2 });
  await waitFor(() => expect(result.current.error).toBe('database_unreachable'));
  expect(result.current.data?.name).toBe('first');
});

it('asks again by itself after the server was busy, without a new version', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let n = 0;
  vi.stubGlobal('fetch', async () => (++n === 1 ? new Response('{"error":"database_unreachable"}', { status: 503 }) : new Response('{"origin":"live","name":"back"}')));
  const { result } = renderHook(() => useApi<{ name: string }>('/a'));
  await waitFor(() => expect(result.current.error).toBe('database_unreachable'));
  await act(() => vi.advanceTimersByTimeAsync(5000));
  await waitFor(() => expect(result.current).toMatchObject({ data: { name: 'back' }, loading: false }));
  expect(result.current.error).toBeUndefined();
  vi.useRealTimers();
});
