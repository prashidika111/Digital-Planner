import { useCallback, useEffect, useRef } from 'react';
import { usePlanner } from '../context/PlannerContext';

export function useKeyedDebouncedSave(groupKey, saveFn, delayMs = 450) {
  const { registerFlusher } = usePlanner();
  const pendingMapRef = useRef(new Map());
  const saveFnRef = useRef(saveFn);

  useEffect(() => {
    saveFnRef.current = saveFn;
  }, [saveFn]);

  const flushKey = useCallback(async (itemKey) => {
    const entry = pendingMapRef.current.get(itemKey);
    if (!entry) return;
    if (entry.timer) clearTimeout(entry.timer);
    pendingMapRef.current.delete(itemKey);
    await saveFnRef.current(...entry.args);
  }, []);

  const cancelKey = useCallback((itemKey) => {
    const entry = pendingMapRef.current.get(itemKey);
    if (!entry) return;
    if (entry.timer) clearTimeout(entry.timer);
    pendingMapRef.current.delete(itemKey);
  }, []);

  const flush = useCallback(async () => {
    const keys = Array.from(pendingMapRef.current.keys());
    await Promise.all(keys.map((k) => flushKey(k)));
  }, [flushKey]);

  const trigger = useCallback(
    (itemKey, ...args) => {
      const existing = pendingMapRef.current.get(itemKey);
      if (existing?.timer) {
        clearTimeout(existing.timer);
      }

      // Merge consecutive partial patch objects for the same item key (e.g., schedule fields)
      let mergedArgs = args;
      if (
        existing &&
        args.length === 2 &&
        existing.args.length === 2 &&
        existing.args[0] === args[0] &&
        typeof existing.args[1] === 'object' &&
        existing.args[1] !== null &&
        !Array.isArray(existing.args[1]) &&
        typeof args[1] === 'object' &&
        args[1] !== null &&
        !Array.isArray(args[1])
      ) {
        mergedArgs = [args[0], { ...existing.args[1], ...args[1] }];
      }

      const timer = setTimeout(() => {
        flushKey(itemKey).catch(() => {});
      }, delayMs);

      pendingMapRef.current.set(itemKey, { timer, args: mergedArgs });
    },
    [delayMs, flushKey]
  );

  useEffect(() => {
    const unregister = registerFlusher(groupKey, flush);
    return () => {
      unregister();
      flush().catch(() => {});
    };
  }, [groupKey, registerFlusher, flush]);

  return { trigger, flush, flushKey, cancelKey };
}

export function useDebouncedSave(key, saveFn, delayMs = 450) {
  const keyed = useKeyedDebouncedSave(key, saveFn, delayMs);
  const trigger = useCallback((...args) => keyed.trigger('__single__', ...args), [keyed]);
  return { trigger, flush: keyed.flush };
}
