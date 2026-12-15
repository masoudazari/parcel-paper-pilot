import { useCallback, useEffect, useRef, useState } from 'react';
import { createLimiter } from './concurrency';
import { prepareItem } from './compress-client';

export type Item = { id: string; file: File; status: 'working' | 'ready' | 'error'; progress: number; outputs: File[]; error?: string | undefined };
const limiter = createLimiter(3);

export function useIntake(preserveDetails: boolean) {
  const [items, setItems] = useState<Item[]>([]);
  const itemsRef = useRef<Item[]>([]);
  itemsRef.current = items;
  const controllers = useRef(new Map<string, AbortController>());
  const patch = useCallback((id: string, change: Partial<Item>) => setItems(current => current.map(item => item.id === id ? { ...item, ...change } : item)), []);
  const start = useCallback((item: Item, details: boolean) => {
    controllers.current.get(item.id)?.abort();
    const controller = new AbortController();
    controllers.current.set(item.id, controller);
    patch(item.id, { status: 'working', progress: 0, outputs: [], error: undefined });
    limiter(() => {
      controller.signal.throwIfAborted();
      return prepareItem(item.file, { preserveDetails: details, signal: controller.signal, onProgress: progress => {
        if (!controller.signal.aborted) patch(item.id, { progress: Math.max(0, Math.min(100, Math.round(progress))) });
      } });
    }).then(outputs => {
      if (!controller.signal.aborted) patch(item.id, { status: 'ready', progress: 100, outputs });
    }).catch(error => {
      if (!controller.signal.aborted) patch(item.id, { status: 'error', error: error instanceof Error ? error.message : 'کاهش حجم ناموفق بود.' });
    }).finally(() => {
      if (controllers.current.get(item.id) === controller) controllers.current.delete(item.id);
    });
  }, [patch]);
  const add = useCallback((files: File[]) => {
    const created: Item[] = files.map(file => ({ id: crypto.randomUUID(), file, status: 'working', progress: 0, outputs: [] }));
    setItems(current => [...current, ...created]);
    created.forEach(item => start(item, preserveDetails));
  }, [preserveDetails, start]);
  const remove = useCallback((id: string) => {
    controllers.current.get(id)?.abort(); controllers.current.delete(id);
    setItems(current => current.filter(item => item.id !== id));
  }, []);
  const clear = useCallback(() => {
    controllers.current.forEach(controller => controller.abort()); controllers.current.clear();
    setItems([]);
  }, []);
  useEffect(() => {
    itemsRef.current.forEach(item => start(item, preserveDetails));
  }, [preserveDetails, start]);
  useEffect(() => {
    const active = controllers.current;
    return () => { active.forEach(controller => controller.abort()); active.clear(); };
  }, []);
  return { items, add, remove, clear, pending: items.some(item => item.status === 'working'), failed: items.some(item => item.status === 'error'), sources: items.flatMap(item => item.outputs) };
}