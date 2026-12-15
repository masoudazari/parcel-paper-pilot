import { describe, expect, it } from 'vitest';
import { createLimiter, mapLimit } from '../lib/concurrency';
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
describe('concurrency', () => {
  it('keeps input order with at most three tasks running', async () => {
    let active = 0; let peak = 0;
    const result = await mapLimit([30, 5, 20, 1, 10], 3, async (delay, index) => { active++; peak = Math.max(peak, active); await wait(delay); active--; return index; });
    expect(result).toEqual([0, 1, 2, 3, 4]);
    expect(peak).toBe(3);
  });
  it('queues beyond two active tasks', async () => {
    const limit = createLimiter(2); let active = 0; let peak = 0;
    await Promise.all(Array.from({ length: 6 }, () => limit(async () => { active++; peak = Math.max(peak, active); await wait(5); active--; })));
    expect(peak).toBe(2);
  });
  it('releases its slot after a synchronous failure', async () => {
    const limit = createLimiter(1);
    await expect(limit(() => { throw new Error('failed'); })).rejects.toThrow('failed');
    expect(await limit(async () => 'next')).toBe('next');
  });
});