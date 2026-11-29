import { useState } from 'react';
import { savePref } from '../data/storage.ts';

/**
 * For a page whose settings are saved under one key (see useSaved): `reset` clears them and
 * gives a new `key` to remount the page, so every setting goes back to its default.
 */
export function useResettable(prefKey: string) {
  const [key, setKey] = useState(0);
  const reset = () => {
    if (!confirm('Reset every setting on this page to its default? Per-unit options and ticked conditions are cleared too.')) return;
    savePref(prefKey, {});
    setKey((k) => k + 1);
  };
  return { key, reset };
}
