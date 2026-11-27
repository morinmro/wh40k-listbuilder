import { TEXT_SIZES, THEMES, setEffects, setMottos, setTextSize, setThemePref, useThemeSettings, type TextSize } from '../theme.ts';
import { usePopover } from './usePopover.ts';

const GROUPS = [...new Set(THEMES.map((t) => t.group))];

/** "Theme ▾" button opening a small panel: theme picker, effects and mottos switches. */
export function ThemeSwitcher() {
  const s = useThemeSettings();
  const { open, setOpen, ref } = usePopover<HTMLDivElement>();
  const label = s.pref === 'system' ? 'System' : (THEMES.find((t) => t.id === s.pref)?.label ?? 'System');

  return (
    <div className="theme-switcher" ref={ref}>
      <button className="theme-toggle" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}>
        <span className="muted small">Theme</span> {label} <span className="caret">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div className="theme-pop" role="dialog" aria-label="Theme settings">
          <label className="field">
            Theme
            <select value={s.pref} onChange={(e) => setThemePref(e.target.value)}>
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
          <label className="field">
            Text size
            <select value={s.textSize} onChange={(e) => setTextSize(e.target.value as TextSize)}>
              {TEXT_SIZES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </label>
          <label className="toggle">
            <input type="checkbox" checked={s.effects} onChange={(e) => setEffects(e.target.checked)} />
            Theme effects <span className="muted small">(fonts, textures, frames)</span>
          </label>
          <label className="toggle">
            <input type="checkbox" checked={s.mottos} onChange={(e) => setMottos(e.target.checked)} />
            Mottos <span className="muted small">(+++ in-universe lines +++)</span>
          </label>
        </div>
      )}
    </div>
  );
}
