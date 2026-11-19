import { describe, expect, it } from 'vitest';
import { framed, linesFor, parseCustomMottos, voiceFor } from '../src/mottos.ts';
import { THEMES } from '../src/theme.ts';

describe('mottos', () => {
  it('every theme has a voice with lines and Checks headings', () => {
    for (const t of THEMES) {
      const v = voiceFor(t.id);
      expect(v.lines.length).toBeGreaterThanOrEqual(10);
      expect(v.empty && v.legal && v.problems).toBeTruthy();
      expect(linesFor(t.id).length).toBeGreaterThanOrEqual(10);
    }
  });
  it('frames lines, leaving terminal lines bare', () => {
    expect(framed('Stand fast.')).toBe('+++ Stand fast. +++');
    expect(framed('> READY')).toBe('> READY');
  });
  it('parses the private file: comments, theme-tagged and general lines', () => {
    const c = parseCustomMottos('# comment\n\n[codex-blue] Hold.\nFor everyone.\n  [Tomb-World]   Wake.  \n');
    expect(c.any).toEqual(['For everyone.']);
    expect(c.byTheme).toEqual({ 'codex-blue': ['Hold.'], 'tomb-world': ['Wake.'] });
  });
});
