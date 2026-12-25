import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { useReplay } from '../src/replay';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it('a moment chosen while the last one is written into the address is not lost', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const slots = ['2026-11-05T07:00:00Z', '2026-11-05T07:15:00Z', '2026-11-05T07:30:00Z'].map((slot) => ({ slot, status: 'captured', stations: 1 }));
  vi.stubGlobal('fetch', async (url: string) => (String(url).endsWith('/api/replay') ? new Response(JSON.stringify({ origin: 'live', publication_id: 1, slots })) : new Promise(() => {})));
  const { result } = renderHook(() => {
    const [asked, ask] = useState<string | null>(null);
    return { asked, ask, replay: useReplay(1, asked, ask) };
  });
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(result.current.replay.index).toBe(2);
  act(() => result.current.replay.go(0));
  act(() => { vi.advanceTimersByTime(250); result.current.replay.go(1); }); // the click comes before the new address is drawn
  expect(result.current.asked).toBe('2026-11-05T07:00Z');
  expect(result.current.replay.index).toBe(1);
  act(() => vi.advanceTimersByTime(250));
  expect(result.current.asked).toBe('2026-11-05T07:15Z'); // the address catches up
  act(() => result.current.ask('2026-11-05T07:00Z')); // the back button
  expect(result.current.replay.index).toBe(0);
});
