import type { CompositionLine } from '../../src/shared/types.ts';

export interface ParsedComposition {
  compositions: CompositionLine[][];
  maxModels: number | null;
  notes: string[];
}

/** "4-9 Intercessor models", "1 Belisarius Cawl – EPIC HERO", "3-6 Kataphron Breachers" */
const PART = /^(\d+)(?:\s*[-–]\s*(\d+))?\s+(.+?)(?:\s+models?)?(?:\s*[–-]\s*EPIC HERO)?$/i;
const OR = /^or:?$/i;
const ONE_OF = /^one of the following:?$/i;
const MAX = /^this unit can contain a maximum of (\d+) models\.?$/i;

/**
 * Parse Datasheets_unit_composition lines (already plain text, in line order).
 *
 * Shapes seen in the data:
 *   single:        "1 Intercessor Sergeant model" / "4-9 Intercessor models"
 *   alternatives:  "1 Sergeant and 9 Troopers" / "OR" / "2 Sergeants and 18 Troopers"
 *   one-of list:   "One of the following:" then one alternative per line
 *   cap:           "This unit can contain a maximum of 10 models."
 * A line may hold several parts joined by ", " and " and ".
 */
export function parseComposition(lines: { line: number; text: string }[]): ParsedComposition {
  const notes: string[] = [];
  let maxModels: number | null = null;
  let oneOfMode = false;
  const groups: CompositionLine[][] = [[]];

  for (const { line, text } of lines) {
    const t = text.trim();
    if (!t) continue;
    let m: RegExpExecArray | null;
    if ((m = MAX.exec(t))) {
      maxModels = Number(m[1]);
      continue;
    }
    if (ONE_OF.test(t)) {
      oneOfMode = true;
      continue;
    }
    if (OR.test(t)) {
      groups.push([]);
      continue;
    }

    // Split only where a new count starts, so "with Bolt Rifle, Bolt Pistol and Knives" stays whole.
    const parts = t.split(/,\s*(?=\d)|\s+and\s+(?=\d)/i).map((p) => p.trim()).filter(Boolean);
    const parsed: CompositionLine[] = [];
    let ok = true;
    for (const p of parts) {
      const pm = PART.exec(p);
      if (!pm) {
        ok = false;
        break;
      }
      const min = Number(pm[1]);
      // A trailing "*" points at a footnote ("2 Gun Servitors*"); it isn't part of the name.
      parsed.push({ line, min, max: pm[2] ? Number(pm[2]) : min, name: pm[3]!.replace(/\*+$/, '').trim() });
    }
    if (!ok) {
      notes.push(t);
      continue;
    }
    if (oneOfMode) groups.push(parsed);
    else groups[groups.length - 1]!.push(...parsed);
  }

  return { compositions: groups.filter((g) => g.length > 0), maxModels, notes };
}
