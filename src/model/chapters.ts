/**
 * Detachment rules that let a Space Marine army include another chapter's units, e.g.
 * "You can include <Chapter> units in your army, even though they do not have the same
 * Chapter faction keyword as other units in your army. The combined points value of such
 * units cannot exceed 500 points. ... you cannot select a <Chapter> model to be your WARLORD."
 *
 * Such a detachment names only that chapter, so the importer marks it as that chapter's;
 * it's really open to any chapter.
 */
import type { Detachment } from '../shared/types.ts';
import type { ArmyList } from './list.ts';
import type { FactionIndex } from './faction.ts';

export interface ChapterAllies {
  detachment: string;
  chapter: string;
  /** Most points the allied chapter's units may cost together (null = no limit). */
  maxPoints: number | null;
  /** Models with this keyword can't be the Warlord. */
  noWarlord: string | null;
}

const plain = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

export function chapterAllies(det: Detachment, chapters: string[]): ChapterAllies | null {
  for (const r of det.rules) {
    const text = plain(r.descriptionHtml);
    const m = /You can include (.+?) units in your army, even though they do not have the same Chapter faction keyword/i.exec(text);
    const chapter = m && chapters.find((c) => c.toLowerCase() === m[1]!.trim().toLowerCase());
    if (!chapter) continue;
    const cap = /combined points (?:value|cost) of such units cannot exceed (\d+) points/i.exec(text);
    const wl = /cannot select an? (.+?) model to be your WARLORD/i.exec(text);
    return {
      detachment: det.name,
      chapter,
      maxPoints: cap ? Number(cap[1]) : null,
      noWarlord: wl ? wl[1]!.trim() : null,
    };
  }
  return null;
}

/** The chapter a detachment is limited to: none when it's the one its allies rule brings in. */
export function detachmentChapter(det: Detachment, chapters: string[]): string | null {
  if (!det.chapter) return null;
  return chapterAllies(det, chapters)?.chapter === det.chapter ? null : det.chapter;
}

/** Other chapters the list's detachments let it include (not its own chapter). */
export function listChapterAllies(list: ArmyList, f: FactionIndex): ChapterAllies[] {
  const out: ChapterAllies[] = [];
  for (const id of list.detachmentIds) {
    const det = f.detachments.get(id);
    const a = det && chapterAllies(det, f.chapters);
    if (a && a.chapter !== list.chapter && !out.some((x) => x.chapter === a.chapter)) out.push(a);
  }
  return out;
}
