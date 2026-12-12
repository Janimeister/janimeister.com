import { useEffect, useRef, useState, useCallback } from 'react';

/**
 * Persist a value in localStorage on user-initiated change.
 *
 * - Reads any existing value during initialisation (SSR-safe).
 * - Writes ONLY after `setValue` has been called, so visitors
 *   who never interact with the consent UI don't get anything
 *   written to their browser.
 * - Survives disabled storage (private browsing) silently.
 */
export function useLocalStorage<T>(
  key: string,
  initial: T,
): [T, (next: T | ((prev: T) => T)) => void, () => void] {
  const [value, setValueState] = useState<T>(() => {
    if (typeof window === 'undefined') return initial;
    try {
      const raw = window.localStorage.getItem(key);
      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });

  // True only while a value set through `setValue` still has to be saved.
  // `remove` clears it, so removing a key never stores the default again.
  const pendingWrite = useRef(false);

  useEffect(() => {
    if (!pendingWrite.current) return;
    pendingWrite.current = false;
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage disabled — silently ignore */
    }
  }, [key, value]);

  const setValue = useCallback((next: T | ((prev: T) => T)) => {
    pendingWrite.current = true;
    setValueState(next);
  }, []);

  const remove = useCallback(() => {
    pendingWrite.current = false;
    try {
      window.localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
    setValueState(initial);
  }, [key, initial]);

  return [value, setValue, remove];
}
