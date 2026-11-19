import { useEffect, useRef, useState } from 'react';
import { THEMES, applyTheme, loadThemePref, saveThemePref, watchSystemTheme, type ThemePref } from '../theme.ts';

const GROUPS = [...new Set(THEMES.map((t) => t.group))];

/** Theme picker: System, the standard themes, then the in-universe palettes. */
export function ThemeSwitcher() {
  const [pref, setPref] = useState<ThemePref>(loadThemePref);
  const prefRef = useRef(pref);
  prefRef.current = pref;

  useEffect(() => watchSystemTheme(() => prefRef.current), []);

  return (
    <label className="theme-switcher">
      <span className="muted small">Theme</span>
      <select
        value={pref}
        onChange={(e) => {
          setPref(e.target.value);
          saveThemePref(e.target.value);
          applyTheme(e.target.value);
        }}
      >
        <option value="system">System</option>
        {GROUPS.map((g) => (
          <optgroup key={g} label={g}>
            {THEMES.filter((t) => t.group === g).map((t) => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}
