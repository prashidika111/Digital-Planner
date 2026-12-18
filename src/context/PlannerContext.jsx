import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

const PlannerContext = createContext(null);

function extractLocalStorageSnapshot() {
  const snapshot = {};
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      if (
        k === 'user' ||
        k === 'daily' ||
        k === 'todos' ||
        k === 'categories' ||
        k === 'schedules' ||
        k.startsWith('entries_') ||
        k.startsWith('reminders_') ||
        k.startsWith('pages_') ||
        k.startsWith('entryTodos_')
      ) {
        snapshot[k] = window.localStorage.getItem(k);
      }
    }
  } catch {
    // Ignore localStorage access errors
  }
  return snapshot;
}

export function PlannerProvider({ children }) {
  const [authStatus, setAuthStatus] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [settings, setSettings] = useState({
    theme: 'light',
    accentPalette: 'pastel-cream',
    homeQuote: "every small step i take is a promise to the future i'm building.",
    lockOnStart: false,
    autoBackupEnabled: true,
    backupRetention: 10,
    dashboardWidgets: {
      stats: true,
      routine: true,
      clock: true,
      gallery: true,
      schedule: true,
      todos: true,
    },
  });

  const [saveState, setSaveState] = useState('saved');
  const [saveError, setSaveError] = useState('');
  const [migrationBanner, setMigrationBanner] = useState(null);
  const retryRef = useRef(null);
  const flushersRef = useRef(new Map());
  const pendingWritesRef = useRef(0);

  const registerFlusher = useCallback((key, fn) => {
    flushersRef.current.set(key, fn);
    return () => {
      flushersRef.current.delete(key);
    };
  }, []);

  const flushAll = useCallback(async () => {
    const fns = Array.from(flushersRef.current.values());
    await Promise.all(
      fns.map(async (fn) => {
        try {
          await fn();
        } catch {
          // handled by trackSave
        }
      })
    );
  }, []);

  const executeTracked = useCallback(async (asyncFn) => {
    pendingWritesRef.current += 1;
    setSaveState('saving');
    setSaveError('');
    try {
      const result = await asyncFn();
      pendingWritesRef.current = Math.max(0, pendingWritesRef.current - 1);
      if (pendingWritesRef.current === 0) {
        setSaveState('saved');
      }
      retryRef.current = null;
      return result;
    } catch (err) {
      pendingWritesRef.current = Math.max(0, pendingWritesRef.current - 1);
      if (err && err.code === 'LOCKED') {
        setAuthStatus((prev) => (prev ? { ...prev, unlocked: false } : prev));
      }
      setSaveState('error');
      setSaveError(err?.message || 'Unable to save.');
      retryRef.current = asyncFn;
      throw err;
    }
  }, []);

  const trackSave = useCallback((asyncFn) => executeTracked(asyncFn), [executeTracked]);

  const retryLastSave = useCallback(async () => {
    if (retryRef.current) {
      return executeTracked(retryRef.current);
    }
  }, [executeTracked]);

  const runAutoMigrationIfNeeded = useCallback(async () => {
    try {
      const snapshot = extractLocalStorageSnapshot();
      if (Object.keys(snapshot).length === 0) return;
      const status = await window.plannerAPI.migration.status();
      if (status.migrated) return;
      const res = await window.plannerAPI.migration.run(snapshot);
      if (res && res.status === 'migrated') {
        setMigrationBanner(res);
      }
    } catch (err) {
      console.warn('Auto localStorage migration check failed:', err);
    }
  }, []);

  const refreshAuthAndSettings = useCallback(async () => {
    try {
      const status = await window.plannerAPI.auth.status();
      setAuthStatus(status);
      if (status.unlocked) {
        const s = await window.plannerAPI.settings.get();
        if (s) setSettings(s);
        await runAutoMigrationIfNeeded();
      }
    } catch (err) {
      console.error('Failed to load auth status:', err);
    } finally {
      setAuthLoading(false);
    }
  }, [runAutoMigrationIfNeeded]);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!window.plannerAPI) {
        if (active) setAuthLoading(false);
        return;
      }
      try {
        const status = await window.plannerAPI.auth.status();
        if (!active) return;
        setAuthStatus(status);
        if (status.unlocked) {
          const s = await window.plannerAPI.settings.get();
          if (active && s) setSettings(s);
          await runAutoMigrationIfNeeded();
        }
      } catch (err) {
        console.error('Failed to load auth status:', err);
      } finally {
        if (active) setAuthLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [runAutoMigrationIfNeeded]);

  useEffect(() => {
    const theme = settings?.theme || 'light';
    document.body.classList.remove('light-theme', 'dark-theme', 'matcha-theme', 'strawberry-theme');
    document.body.classList.add(`${theme}-theme`);
  }, [settings?.theme]);

  useEffect(() => {
    if (!window.plannerAPI?.lifecycle?.onBeforeClose) return;
    const unsubscribe = window.plannerAPI.lifecycle.onBeforeClose(async () => {
      try {
        await flushAll();
        await window.plannerAPI.lifecycle.flushBeforeClose();
      } finally {
        window.plannerAPI.lifecycle.confirmReadyToClose();
      }
    });
    return unsubscribe;
  }, [flushAll]);

  const updateSettings = useCallback(
    async (patch) => {
      const updated = await trackSave(() => window.plannerAPI.settings.update(patch));
      setSettings(updated);
      return updated;
    },
    [trackSave]
  );

  const lockApp = useCallback(async () => {
    await flushAll();
    const status = await window.plannerAPI.auth.lock();
    setAuthStatus(status);
  }, [flushAll]);

  const handleAuthSuccess = useCallback(
    async (status) => {
      setAuthStatus(status);
      if (status?.unlocked) {
        const s = await window.plannerAPI.settings.get();
        if (s) setSettings(s);
        await runAutoMigrationIfNeeded();
      }
    },
    [runAutoMigrationIfNeeded]
  );

  return (
    <PlannerContext.Provider
      value={{
        authStatus,
        authLoading,
        settings,
        saveState,
        saveError,
        migrationBanner,
        setMigrationBanner,
        trackSave,
        retryLastSave,
        registerFlusher,
        flushAll,
        updateSettings,
        lockApp,
        handleAuthSuccess,
        refreshAuthAndSettings,
      }}
    >
      {children}
    </PlannerContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function usePlanner() {
  const ctx = useContext(PlannerContext);
  if (!ctx) throw new Error('usePlanner must be used inside PlannerProvider');
  return ctx;
}
