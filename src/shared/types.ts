/**
 * Normalised data model produced by `scripts/import` and consumed by the app.
 *
 * Fields ending in `Html` hold sanitised rules text (see scripts/import/html.ts):
 * only basic formatting tags survive, and links become plain spans.
 */

/** Bump whenever the shape below changes, so the app can ask for a re-import. */
export const DATA_FORMAT_VERSION = 3;

export interface DataIndex {
  formatVersion: number;
  /** When `npm run import-data` ran. */
  generatedAt: string;
  /** The data source's own export timestamp (Last_update.csv). */
  sourceUpdated: string;
  factions: FactionSummary[];
}

export interface FactionSummary {
  id: string;
  name: string;
  datasheetCount: number;
  legendsDatasheetCount: number;
  detachmentCount: number;
}

export interface SourceInfo {
  id: string;
  name: string;
  type: string;
  edition: string;
  version: string;
  errataDate: string;
  isLegends: boolean;
}

/** Everything one faction needs: public/data/factions/<id>.json */
export interface FactionData {
  formatVersion: number;
  id: string;
  name: string;
  sources: Record<string, SourceInfo>;
  datasheets: Datasheet[];
  detachments: Detachment[];
  enhancements: Enhancement[];
  stratagems: Stratagem[];
  /** Shared abilities (Core / Faction) referenced from datasheets by id. */
  abilities: Record<string, AbilityDef>;
}

/** Rules shared by every army: public/data/core.json */
export interface CoreData {
  formatVersion: number;
  abilities: Record<string, AbilityDef>;
  stratagems: Stratagem[];
}

export interface AbilityDef {
  id: string;
  name: string;
  factionId: string;
  descriptionHtml: string;
}

export interface Datasheet {
  id: string;
  name: string;
  factionId: string;
  sourceId: string;
  isLegends: boolean;
  role: string;
  /** Source page slug, used to resolve leader links in rules text. */
  slug: string;

  // Derived list-building flags
  isCharacter: boolean;
  isEpicHero: boolean;
  isBattleline: boolean;
  /** Support Leader: may join a bodyguard unit alongside a regular Leader. */
  isSupport: boolean;
  /** Has a "SUPREME COMMANDER"-style rule forcing it to be the Warlord. */
  mustBeWarlord: boolean;
  /**
   * The rule saying this unit can't be given enhancements ("This model cannot be given
   * Enhancements"), by name, or null. Enhancements that name the unit still apply.
   */
  noEnhancementsRule?: string | null;

  loadoutHtml: string;
  transportHtml: string;
  leaderHeadHtml: string;
  leaderFooterHtml: string;
  damaged: { wounds: string; descriptionHtml: string } | null;

  models: ModelProfile[];
  /**
   * Allowed unit compositions. Most units have exactly one; some list
   * alternatives ("... OR ...", "One of the following:").
   */
  compositions: CompositionLine[][];
  /** "This unit can contain a maximum of N models." */
  maxModels: number | null;
  /** Raw composition lines the importer could not parse. */
  compositionNotes: string[];
  points: PointsContext[];
  /** Per-item wargear surcharges, e.g. "per Lascannon: 5". */
  wargearCosts: WargearCost[];
  /** Wargear options as written. */
  options: WargearOptionText[];
  /** The same options parsed into choices the app can apply and check. */
  wargearOptions: WargearOption[];
  weapons: WeaponProfile[];
  abilities: DatasheetAbility[];
  keywords: Keyword[];

  /** Datasheet ids this unit can be attached to as a Leader. */
  leads: string[];
  /** Ids of datasheets whose Leaders this unit also accepts ("ATTACHED UNIT"). */
  acceptsLeadersOf: string[];
  /**
   * Leader-side exception: this Leader may join a unit that already has a Leader
   * whose name or keyword matches one of these. ['*'] = any other Leader.
   */
  joinsAlongside: string[] | null;
  /** Bodyguard-side exception: this unit may take more than the usual Leaders. */
  extraLeaders: ExtraLeaders | null;
  enhancementIds: string[];
  detachmentAbilityIds: string[];
  stratagemIds: string[];
}

export interface ExtraLeaders {
  /** Total Leader units allowed. */
  max: number;
  /** Only when the unit has at least this many models. */
  minModels: number | null;
  /** At most one of the Leaders may have this keyword (e.g. "Command Squad"). */
  maxOneWithKeyword: string | null;
}

export interface ModelProfile {
  line: number;
  name: string;
  M: string;
  T: string;
  Sv: string;
  invSv: string;
  invSvDescription: string;
  W: string;
  Ld: string;
  OC: string;
  baseSize: string;
  baseSizeDescription: string;
}

/** e.g. "4-9 Intercessor models" -> { min: 4, max: 9, name: "Intercessor" } */
export interface CompositionLine {
  line: number;
  min: number;
  max: number;
  name: string;
}

/**
 * A pricing table. Most units have one with `label: null`. Some (e.g. Imperial
 * Agents) have one per context, such as "Assigned Agent".
 */
export interface PointsContext {
  label: string | null;
  tiers: PointsTier[];
}

/** Prices for the Nth copy of a datasheet: copies `fromCopy`..`toCopy` (null = no upper bound). */
export interface PointsTier {
  fromCopy: number;
  toCopy: number | null;
  /** One price per unit size. `maxModels` > `models` means any size in that range costs the same. */
  sizes: { models: number; maxModels: number; cost: number }[];
}

export interface WargearCost {
  name: string;
  cost: number;
}

export interface WargearOptionText {
  line: number;
  html: string;
}

export interface WargearItem {
  n: number;
  name: string;
}

/**
 * How many models may take an option:
 *  - each:      every eligible model may (e.g. "This model", "Any number of models", "The Sergeant")
 *  - all:       all eligible models or none ("All models in this unit can each...")
 *  - upTo:      at most n models ("Up to 2 Storm Guardians", "1 model")
 *  - perModels: n models for every `per` models in the unit ("For every 5 models in this unit, 1 model...")
 *  - eachItem:  once per copy of the replaced item ("each shuriken cannon it is equipped with")
 */
export type WargearLimit =
  | { kind: 'each' }
  | { kind: 'all' }
  | { kind: 'upTo'; n: number }
  | { kind: 'perModels'; per: number; n: number }
  | { kind: 'eachItem' };

export interface WargearOption {
  line: number;
  /** Original sentence, sanitised. */
  html: string;
  /** 'choice' options are applied and checked; 'note' and 'unparsed' are shown as text only. */
  kind: 'choice' | 'note' | 'unparsed';
  /** Composition model name this applies to (e.g. "Intercessor Sergeant"); null = any model. */
  target: string | null;
  /** Gear held by the unit rather than a model (e.g. "it can have 1 Aspect Shrine token"). */
  unitLevel: boolean;
  limit: WargearLimit;
  /** Items each taker gives up. Empty means the choice is added gear. */
  replaces: WargearItem[];
  /** 'all': every listed item is replaced. 'any': one of them ("power sword or shuriken rifle"). */
  replacesMode: 'all' | 'any';
  /** Alternatives; each is the set of items a taker gains. */
  choices: WargearItem[][];
  /** How many picks one model may make ("up to two of the following"). */
  picksPerModel: number;
  /** Picks by one model must differ ("cannot take duplicates"). */
  noDuplicates: boolean;
  /** Most times any single choice may be taken in the unit ("duplicates are not allowed" = 1). */
  maxPerChoice: number | null;
  /**
   * A higher per-choice limit for larger units, from a footnote such as "...unless it
   * contains 20 models, in which case you cannot select the same weapon more than twice".
   */
  maxPerChoiceAt?: { minModels: number; max: number } | null;
}

export interface WeaponProfile {
  line: number;
  lineInWargear: number;
  name: string;
  /** Weapon abilities, e.g. "LETHAL HITS, Rapid Fire 1". */
  abilitiesHtml: string;
  range: string;
  type: 'Ranged' | 'Melee' | string;
  A: string;
  BS_WS: string;
  S: string;
  AP: string;
  D: string;
  dice: string;
}

export interface DatasheetAbility {
  line: number;
  /** Set when this refers to a shared ability in AbilityDef. */
  abilityId: string;
  name: string;
  descriptionHtml: string;
  /** Core | Faction | Datasheet | Wargear | Special ... */
  type: string;
  /** e.g. 'Scouts 6"' or the Feel No Pain value. */
  parameter: string;
  model: string;
}

export interface Keyword {
  keyword: string;
  model: string;
  isFaction: boolean;
}

export interface Detachment {
  id: string;
  name: string;
  legendHtml: string;
  /** Source detachment type; "Boarding Actions" detachments are not matched play. */
  type: string;
  isBoardingActions: boolean;
  /** Detachment Point cost. */
  dp: number;
  /** Per-keyword DP overrides, e.g. Black Templars: 2. */
  dpOverrides: { keyword: string; dp: number }[];
  /** Force dispositions this detachment allows; the army picks exactly one. */
  dispositions: string[];
  /**
   * The chapter this detachment belongs to (Space Marines), when its rules, stratagems
   * and enhancements mention exactly one chapter. null = open to any chapter.
   */
  chapter?: string | null;
  rules: DetachmentRule[];
  /** Keywords the detachment gives units (only those that matter for list building). */
  keywordGrants?: KeywordGrant[];
  /** "Your army must include three or more WAR DOG units." */
  unitRequirements?: UnitRequirement[];
}

/**
 * A detachment rule giving units a keyword, e.g. "WAR DOG units from your army have the
 * BATTLELINE keyword".
 */
export interface KeywordGrant {
  /** Unique within the faction: `${detachmentId}:${n}`. */
  id: string;
  /** Detachment rule name. */
  rule: string;
  /** e.g. 'Battleline', 'Character', 'Ynnari', 'Soul Forge' */
  keyword: string;
  /** The units as the rule names them, e.g. "TEMPESTUS SCIONS". */
  targets: string;
  /** Datasheets the rule covers. */
  datasheetIds: string[];
  /** Only while the Warlord is one of these datasheets. */
  warlord: { text: string; datasheetIds: string[] } | null;
  /** The player picks which units get it: at least `min`, at most `max` (null = any number). */
  choose: { min: number; max: number | null } | null;
}

export interface UnitRequirement {
  rule: string;
  text: string;
  min: number;
  datasheetIds: string[];
}

export interface DetachmentRule {
  id: string;
  name: string;
  legendHtml: string;
  descriptionHtml: string;
}

export interface Enhancement {
  id: string;
  name: string;
  cost: number;
  detachmentId: string;
  detachmentName: string;
  /** Upgrades are enhancements for non-Character units. */
  isUpgrade: boolean;
  /** Enhancements: 1. Upgrades: 3, or 1 when marked "(one per army)". */
  maxPerArmy: number;
  legendHtml: string;
  descriptionHtml: string;
  /** Datasheets that can take this enhancement, per the source data. */
  eligibleDatasheetIds: string[];
  /**
   * Epic Heroes that may take this despite the no-enhancements-on-Epic-Heroes
   * rule, because the text names them ("Prince Yriel unit only").
   * Other Epic Heroes in `eligibleDatasheetIds` are keyword matches and are blocked.
   */
  epicHeroExceptionIds: string[];
  /**
   * Datasheets the text names outright ("Prince Yriel unit only"): they may take it
   * despite being an Epic Hero or having a no-enhancements rule.
   */
  namedDatasheetIds?: string[];
  /** Units the bearer may additionally lead (from `support_leader`). */
  grantsLeaderOf: string[];
  weapons: WeaponProfile[];
}

export interface Stratagem {
  id: string;
  name: string;
  factionId: string;
  type: string;
  cpCost: string;
  legendHtml: string;
  turn: string;
  phase: string;
  detachmentId: string;
  detachmentName: string;
  descriptionHtml: string;
}
