/**
 * Colour themes. The saved preference is a theme id or 'system'; the page always gets
 * a resolved `data-theme` on <html> (system -> light/dark), which styles.css keys off.
 * index.html applies the saved theme before the app loads, so there's no flash.
 */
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
  { id: 'spirit-stone', label: 'Spirit Stone', group: 'Xenos & Chaos' },
  { id: 'greater-good', label: 'Greater Good', group: 'Xenos & Chaos' },
  { id: 'tomb-world', label: 'Tomb World', group: 'Xenos & Chaos' },
  { id: 'grandfathers-garden', label: "Grandfather's Garden", group: 'Xenos & Chaos' },
];

export type ThemePref = 'system' | string;

const KEY = 'wh40k-listbuilder:pref:theme';
const media = () => (typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null);
const known = (id: string | null): id is string => !!id && THEMES.some((t) => t.id === id);

export function loadThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return known(v) ? v : 'system';
  } catch {
    return 'system';
  }
}

export function saveThemePref(pref: ThemePref): void {
  try {
    if (pref === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, pref);
  } catch {
    // Not saved; the choice still applies for this visit.
  }
}

export function applyTheme(pref: ThemePref): void {
  const resolved = known(pref) ? pref : media()?.matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = resolved;
}

/** Keep following the operating system while the preference is 'system'. */
export function watchSystemTheme(getPref: () => ThemePref): () => void {
  const m = media();
  if (!m) return () => {};
  const onChange = () => {
    if (getPref() === 'system') applyTheme('system');
  };
  m.addEventListener('change', onChange);
  return () => m.removeEventListener('change', onChange);
}
