import { useRef, useState } from 'react';
import { loadPref, savePref } from '../data/storage.ts';

/**
 * State that survives leaving and reopening a page (and reloads), saved under one
 * preference key. Returns a hook making useState-style pairs for named fields.
 */
export function useSaved(key: string) {
  const store = useRef<{ key: string; data: Record<string, unknown> } | null>(null);
  if (store.current === null || store.current.key !== key) {
    const saved = loadPref<unknown>(key, {});
    store.current = { key, data: saved && typeof saved === 'object' && !Array.isArray(saved) ? (saved as Record<string, unknown>) : {} };
  }
  return function useField<T>(name: string, initial: T, valid: (v: unknown) => boolean = (v) => typeof v === typeof initial) {
    const [value, setValue] = useState<T>(() => {
      const v = store.current!.data[name];
      return v !== undefined && valid(v) ? (v as T) : initial;
    });
    const set = (next: T | ((prev: T) => T)) =>
      setValue((prev) => {
        const v = typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
        store.current!.data[name] = v;
        savePref(store.current!.key, store.current!.data);
        return v;
      });
    return [value, set] as const;
  };
}

export const isObject = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v);
