import { useMemo } from 'react';
import { useThemeSettings } from '../theme.ts';
import { framed, linesFor, useCustomMottosVersion } from '../mottos.ts';

/**
 * One in-universe line for the current theme. A new line is picked when the theme
 * changes or `seed` changes (e.g. opening a different list), not on every render.
 */
export function Motto({ seed, className }: { seed?: string; className?: string }) {
  const { resolved, mottos } = useThemeSettings();
  const version = useCustomMottosVersion();
  const line = useMemo(() => {
    const lines = linesFor(resolved);
    return lines[Math.floor(Math.random() * lines.length)] ?? '';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolved, seed, version]);
  if (!mottos || !line) return null;
  return (
    <span className={`motto ${className ?? ''}`} title={framed(line)}>
      {framed(line)}
    </span>
  );
}
