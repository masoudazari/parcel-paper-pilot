import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const { prepare } = vi.hoisted(() => ({ prepare: vi.fn() }));
vi.mock('../lib/compress-client', () => ({ prepareItem: prepare }));
import { useIntake } from '../lib/use-intake';
const file = (name: string) => new File(['jpeg'], name, { type: 'image/jpeg' });
beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);
describe('intake preparation', () => {
  it('keeps selection order when three concurrent photos finish out of order', async () => {
    let active = 0; let peak = 0;
    prepare.mockImplementation(async (source: File) => { active++; peak = Math.max(peak, active); await new Promise(resolve => setTimeout(resolve, source.name === '0.jpg' ? 30 : 5)); active--; return [source]; });
    const { result } = renderHook(() => useIntake(false));
    act(() => result.current.add(Array.from({ length: 6 }, (_, i) => file(`${i}.jpg`))));
    expect(result.current.pending).toBe(true);
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(peak).toBe(3);
    expect(result.current.sources.map(source => source.name)).toEqual(['0.jpg', '1.jpg', '2.jpg', '3.jpg', '4.jpg', '5.jpg']);
  });
  it('recompresses originals when detail settings change', async () => {
    prepare.mockImplementation(async (source: File) => [source]);
    const { result, rerender } = renderHook(({ details }) => useIntake(details), { initialProps: { details: false } });
    const source = file('x.jpg');
    act(() => result.current.add([source]));
    await waitFor(() => expect(result.current.pending).toBe(false));
    rerender({ details: true });
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(prepare).toHaveBeenLastCalledWith(source, expect.objectContaining({ preserveDetails: true }));
  });
  it('aborts removed work and ignores late results', async () => {
    let finish: ((files: File[]) => void) | undefined;
    let signal: AbortSignal | undefined;
    prepare.mockImplementation((_source: File, options: { signal: AbortSignal }) => { signal = options.signal; return new Promise(resolve => { finish = resolve; }); });
    const { result } = renderHook(() => useIntake(false));
    await act(async () => result.current.add([file('x.jpg')]));
    const id = result.current.items[0]?.id;
    if (!id) throw new Error('Missing item');
    act(() => result.current.remove(id));
    expect(signal?.aborted).toBe(true);
    await act(async () => finish?.([file('late.jpg')]));
    expect(result.current.sources).toEqual([]);
  });
  it('flags a failed photo and clears it without extraction', async () => {
    prepare.mockRejectedValue(new Error('bad photo'));
    const { result } = renderHook(() => useIntake(false));
    act(() => result.current.add([file('x.jpg')]));
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current.sources).toEqual([]);
    act(() => result.current.clear());
    expect(result.current.failed).toBe(false);
  });
});