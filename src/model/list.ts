/** An army list as the user builds it. Persisted to browser storage as JSON. */

export const LIST_FORMAT_VERSION = 1;

export type BattleSizePoints = 1000 | 2000 | 3000;

export interface BattleSize {
  points: BattleSizePoints;
  name: string;
  /** Detachment Point budget. */
  maxDp: number;
  /** At 1000 pts a single detachment may exceed the budget (up to the 3 DP hard cap). */
  singleDetachmentMayExceed: boolean;
}

export const BATTLE_SIZES: BattleSize[] = [
  { points: 1000, name: 'Incursion', maxDp: 2, singleDetachmentMayExceed: true },
  { points: 2000, name: 'Strike Force', maxDp: 3, singleDetachmentMayExceed: false },
  { points: 3000, name: 'Onslaught', maxDp: 3, singleDetachmentMayExceed: false },
];
/** No army may ever exceed this many Detachment Points. */
export const DP_HARD_CAP = 3;

export function battleSize(points: number): BattleSize {
  return BATTLE_SIZES.find((b) => b.points === points) ?? BATTLE_SIZES[1]!;
}

export interface ArmyList {
  formatVersion: number;
  id: string;
  name: string;
  factionId: string;
  battleSize: BattleSizePoints;
  /** Space Marine chapter (a faction keyword such as "Space Wolves"), if chosen. */
  chapter: string | null;
  detachmentIds: string[];
  /** The army's single force disposition. */
  disposition: string | null;
  /** Who made the list (optional). */
  author?: string | null;
  /** The event it's for (optional). */
  event?: string | null;
  /** false: don't note units the model collection can't cover (on when unset). */
  checkCollection?: boolean;
  units: ListUnit[];
  createdAt: string;
  updatedAt: string;
}

export interface ListUnit {
  /** Unique within the list. */
  uid: string;
  datasheetId: string;
  /** Which pricing context applies (null = the default/only one). */
  pointsLabel: string | null;
  /** Chosen unit size (number of models). */
  models: number;
  /** Index into Datasheet.compositions when several alternatives fit this size. */
  compositionIndex: number;
  enhancementId: string | null;
  /** uid of the bodyguard unit this Leader is attached to. */
  attachedToUid: string | null;
  isWarlord: boolean;
  /**
   * Wargear choices: option line -> number of takers for each choice
   * (index matches WargearOption.choices). Missing = default loadout.
   */
  wargear: Record<string, number[]>;
  /**
   * Keyword grants (KeywordGrant.id) the player picked this unit for, e.g. the Titanic
   * units a Steel Hammer army makes Characters.
   */
  keywordPicks?: string[];
  /** The keyword picked for a datasheet that asks for one (e.g. a Daemonic Allegiance: "Khorne"). */
  keywordChoice?: string;
}

export function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function newList(factionId: string, name: string, points: BattleSizePoints = 2000): ArmyList {
  const now = new Date().toISOString();
  return {
    formatVersion: LIST_FORMAT_VERSION,
    id: newId(),
    name,
    factionId,
    battleSize: points,
    chapter: null,
    detachmentIds: [],
    disposition: null,
    units: [],
    createdAt: now,
    updatedAt: now,
  };
}
