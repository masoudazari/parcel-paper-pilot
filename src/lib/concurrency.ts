export function createLimiter(limit: number) {
  if (!Number.isInteger(limit) || limit < 1) throw new Error('Invalid concurrency limit');
  let active = 0;
  const queue: Array<() => void> = [];
  const release = () => { active--; queue.shift()?.(); };
  return <T>(task: () => Promise<T>) => new Promise<T>((resolve, reject) => {
    const start = () => { active++; Promise.resolve().then(task).then(resolve, reject).finally(release); };
    if (active < limit) start(); else queue.push(start);
  });
}

export async function mapLimit<T, R>(items: T[], limit: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  if (!Number.isInteger(limit) || limit < 1) throw new Error('Invalid concurrency limit');
  const results = new Array<R>(items.length);
  let next = 0;
  const run = async () => {
    for (;;) {
      const index = next++;
      if (index >= items.length) return;
      const item = items[index];
      if (item === undefined) throw new Error('Missing input');
      results[index] = await worker(item, index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}