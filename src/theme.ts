/**
 * Colour themes and their extras.
 *
 * The page always carries:
 *   data-theme  the resolved theme id ('system' -> 'light' / 'dark')
 *   data-fx     'on' | 'off'  theme effects (fonts, textures, frames, ornaments)
 * styles.css keys colours off data-theme and themes.css keys effects off both.
 * index.html applies these before the app loads, so there's no flash.
 */
import { useSyncExternalStore } from 'react';

export interface ThemeInfo {
  id: string;
  label: string;
  group: 'Standard' | 'Imperial' | 'Xenos & Chaos';
}

export const THEMES: ThemeInfo[] = [
  { id: 'light', label: 'Light', group: 'Standard' },
  { id: 'dark', label: 'Dark', group: 'Standard' },
  { id: 'codex-blue', label: 'Codex Blue', group: 'Imperial' },
  { id: 'machine-cult', label: 'Machine Cult', group: 'Imperial' },
  { id: 'red-thirst', label: 'Red Thirst', group: 'Imperial' },
  { id: 'siege-masters', label: 'Siege Masters', group: 'Imperial' },
  { id: 'flak-and-khaki', label: 'Flak & Khaki', group: 'Imperial' },
  { id: 'bolter-and-prayer', label: 'Bolter & Prayer', group: 'Imperial' },
  { id: 'machine-spirit', label: 'Machine Spirit', group: 'Imperial' },
  { id: 'the-unforgiven', label: 'The Unforgiven', group: 'Imperial' },
  { id: 'spirit-stone', label: 'Spirit Stone', group: 'Xenos & Chaos' },
  { id: 'greater-good', label: 'Greater Good', group: 'Xenos & Chaos' },
  { id: 'tomb-world', label: 'Tomb World', group: 'Xenos & Chaos' },
  { id: 'grandfathers-garden', label: "Grandfather's Garden", group: 'Xenos & Chaos' },
  { id: 'rubric-dust', label: 'Rubric Dust', group: 'Xenos & Chaos' },
  { id: 'pursuit-of-perfection', label: 'Pursuit of Perfection', group: 'Xenos & Chaos' },
  { id: 'more-dakka', label: 'More Dakka', group: 'Xenos & Chaos' },
];

export type ThemePref = 'system' | string;

export interface ThemeSettings {
  /** What the user picked ('system' or a theme id). */
  pref: ThemePref;
  /** The theme actually shown. */
  resolved: string;
  /** Fonts, textures, frames and ornaments on top of the colours. */
  effects: boolean;
  /** In-universe lines in the header, empty list and Checks window. */
  mottos: boolean;
  /** Interface text size. */
  textSize: TextSize;
}

export type TextSize = 'small' | 'default' | 'large' | 'xlarge';
export const TEXT_SIZES: { id: TextSize; label: string }[] = [
  { id: 'small', label: 'Small' },
  { id: 'default', label: 'Default' },
  { id: 'large', label: 'Large' },
  { id: 'xlarge', label: 'Extra large' },
];
const isTextSize = (v: string | null): v is TextSize => TEXT_SIZES.some((t) => t.id === v);

const KEYS = {
  theme: 'wh40k-listbuilder:pref:theme',
  fx: 'wh40k-listbuilder:pref:fx',
  mottos: 'wh40k-listbuilder:pref:mottos',
  text: 'wh40k-listbuilder:pref:text',
};
const media = () => (typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null);
const known = (id: string | null): id is string => !!id && THEMES.some((t) => t.id === id);

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Not saved; the choice still applies for this visit.
  }
}

function resolve(pref: ThemePref): string {
  return known(pref) ? pref : media()?.matches ? 'dark' : 'light';
}

function load(): ThemeSettings {
  const saved = read(KEYS.theme);
  const pref = known(saved) ? saved : 'system';
  return { pref, resolved: resolve(pref), effects: read(KEYS.fx) !== 'off', mottos: read(KEYS.mottos) !== 'off', textSize: isTextSize(read(KEYS.text)) ? (read(KEYS.text) as TextSize) : 'default' };
}

// ---- A tiny store so components re-render when the theme changes ----
let current = load();
const listeners = new Set<() => void>();

function apply(): void {
  const el = document.documentElement;
  el.dataset.theme = current.resolved;
  el.dataset.fx = current.effects ? 'on' : 'off';
  el.dataset.text = current.textSize;
}

function set(patch: Partial<ThemeSettings>): void {
  const next = { ...current, ...patch };
  next.resolved = resolve(next.pref);
  current = next;
  apply();
  for (const l of listeners) l();
}

export function initTheme(): void {
  apply();
  // Keep following the operating system while the preference is 'system'.
  media()?.addEventListener('change', () => {
    if (current.pref === 'system') set({});
  });
}

export function setThemePref(pref: ThemePref): void {
  write(KEYS.theme, pref === 'system' ? null : pref);
  set({ pref });
}
export function setEffects(on: boolean): void {
  write(KEYS.fx, on ? null : 'off');
  set({ effects: on });
}
export function setTextSize(size: TextSize): void {
  write(KEYS.text, size === 'default' ? null : size);
  set({ textSize: size });
}
export function setMottos(on: boolean): void {
  write(KEYS.mottos, on ? null : 'off');
  set({ mottos: on });
}

export function useThemeSettings(): ThemeSettings {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );
}
