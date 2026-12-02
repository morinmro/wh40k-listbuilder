import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { isObject, useSaved } from './useSaved.ts';
import type { DataIndex, Datasheet, FactionData } from '../shared/types.ts';
import type { ArmyList } from '../model/list.ts';
import { loadFaction } from '../data/load.ts';
import { DEFAULT_SITUATION, percentile, simulate, targetModels, targetToughness, type Situation, type Weapon } from '../combat/engine.ts';
import { BonusList, Check, ListSelect, Mod, RerollSelect } from './controls.tsx';
import { attackerUnits, attackerWeapons, buildTarget, defaultCount, grantText, lowerKeywords, sizeRange, toWeapon, type AttackerUnit, type AttackerWeapon } from '../combat/units.ts';
import { applyAttackBonuses, bonusesFor, listAttackBonuses } from '../combat/bonuses.ts';
import { ThemeSwitcher } from './ThemeSwitcher.tsx';
import { useFactionIndex } from './useFactionIndex.ts';
import { useResettable } from './useResettable.ts';
import { keywordLookup } from '../model/extraKeywords.ts';

interface Props {
  lists: ArmyList[];
  /** Opened from a list: it attacks. */
  listId?: string;
  /** Where the back button goes ("Lists", or the list's name). */
  backLabel: string;
  index: DataIndex;
  /** Start with this list unit attacking (a Leader opens its whole attached unit). */
  attackerUid?: string;
  onClose: () => void;
}

const TRIALS = 10000;

interface WeaponPick {
  on: boolean;
  profile: number;
  count: number;
}

/** Default picks: every weapon on, except pistols on models with another ranged weapon. */
function defaultPicks(weapons: AttackerWeapon[]): Record<string, WeaponPick> {
  const out: Record<string, WeaponPick> = {};
  for (const w of weapons) {
    const count = defaultCount(w, weapons);
    out[w.key] = { on: count > 0, profile: 0, count: count > 0 ? count : w.count };
  }
  return out;
}

const pct = (p: number) => (p >= 0.995 ? '>99%' : p > 0 && p < 0.005 ? '<1%' : `${Math.round(p * 100)}%`);
const num = (v: number) => (Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2));

const isNumOrNull = (v: unknown) => v === null || typeof v === 'number';

/** The Combat calculator, with a Reset that returns every setting to its default. */
export function CombatView(props: Props) {
  const { key, reset } = useResettable('combat');
  return <CombatPage key={key} {...props} onReset={reset} />;
}

function CombatPage({ lists, listId: openList, index, attackerUid: openOn, backLabel, onClose, onReset }: Props & { onReset: () => void }) {
  const useField = useSaved('combat');
  const factionName = (id: string) => index.factions.find((x) => x.id === id)?.name ?? id;
  // The attacking list: chosen in a drop-down, remembered; opened from a list, that one.
  const usable = lists.filter((l) => l.units.length);
  const [savedList, setListId] = useField('attackerList', '');
  const opening = useRef(openList);
  const list = usable.find((l) => l.id === (opening.current ?? savedList)) ?? usable[0] ?? null;
  const f = useFactionIndex(list?.factionId);
  const attackers = useMemo(() => (list && f ? attackerUnits(list, (id) => f.datasheets.get(id)) : []), [list, f]);
  const [attackerUid, setAttackerUid] = useField('attacker', attackers[0]?.uid ?? '');
  /** 'list': a unit of this list; 'any': any unit of any faction, at its default loadout. */
  const [source, setSource] = useField<'list' | 'any'>('attackerSource', 'list', (v) => v === 'list' || v === 'any');
  // Opened from a unit in the roster: attack with it (or the unit it's attached to).
  useEffect(() => {
    if (openList) setListId(openList);
    opening.current = undefined;
    if (!openOn && !openList) return;
    setSource('list');
    if (!openOn) return;
    const u = lists.find((l) => l.id === openList)?.units.find((x) => x.uid === openOn);
    setAttackerUid(u?.attachedToUid ?? openOn);
    // Only when opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openOn]);
  const listAttacker = attackers.find((a) => a.uid === attackerUid) ?? attackers[0] ?? null;

  // ---- an attacker from any faction
  const factions = index.factions.filter((x) => x.datasheetCount > 0);
  const homeFaction = list?.factionId ?? factions[0]?.id ?? '';
  const [anyFaction, setAnyFaction] = useField('anyFaction', homeFaction);
  const anyFactionId = factions.some((x) => x.id === anyFaction) ? anyFaction : homeFaction;
  const [anyData, setAnyData] = useState<FactionData | null>(null);
  useEffect(() => {
    if (source !== 'any') return;
    let live = true;
    setAnyData(null);
    loadFaction(anyFactionId).then((d) => live && setAnyData(d)).catch(() => live && setAnyData(null));
    return () => {
      live = false;
    };
  }, [source, anyFactionId]);
  const anySheets = useMemo(
    () => (anyData?.datasheets ?? []).filter((d) => d.models.length && d.weapons.length && !d.isLegends).sort((a, b) => a.name.localeCompare(b.name)),
    [anyData],
  );
  const [anyUnitId, setAnyUnitId] = useField('anyUnit', '');
  const anyDs = anySheets.find((d) => d.id === anyUnitId) ?? anySheets[0] ?? null;
  const anyRange = anyDs ? sizeRange(anyDs) : { min: 1, max: 1 };
  const [anySize, setAnySize] = useField('anySize', 0);
  const anyModels = Math.min(anyRange.max, Math.max(anyRange.min, anySize || anyRange.min));
  const anyAttacker: AttackerUnit | null = useMemo(
    () =>
      anyDs
        ? {
            uid: `any:${anyDs.id}:${anyModels}`,
            label: `${anyDs.name} (${anyModels})`,
            members: [{ ds: anyDs, unit: { uid: `any:${anyDs.id}`, datasheetId: anyDs.id, pointsLabel: null, models: anyModels, compositionIndex: 0, enhancementId: null, attachedToUid: null, isWarlord: false, wargear: {} } }],
          }
        : null,
    [anyDs, anyModels],
  );
  const attacker = source === 'any' ? anyAttacker : listAttacker;
  const [savedSit, setSit] = useField<Situation>('situation', DEFAULT_SITUATION, isObject);
  // Fill in any fields added since the situation was saved.
  const sit = useMemo(() => ({ ...DEFAULT_SITUATION, ...savedSit }), [savedSit]);
  const patch = (p: Partial<Situation>) => setSit((s) => ({ ...s, ...p }));

  const { weapons, grants, bonuses: unitBonusList } = useMemo(
    () => (attacker ? attackerWeapons(attacker.members, (id) => f?.enhancements.get(id)) : { weapons: [], grants: [], bonuses: [] }),
    [attacker, f],
  );
  /** Ranged weapons in the Shooting phase, melee weapons in the Fight phase. */
  const phaseKind = sit.phase === 'fight' ? 'Melee' : 'Ranged';
  const phaseGrants = grants.filter((g) => !g.kind || g.kind === phaseKind);
  const phaseWeapons = useMemo(() => weapons.filter((w) => w.kind === phaseKind), [weapons, phaseKind]);
  // Changed weapons only; the rest use their defaults. Keys include the unit's id, so each
  // attacker keeps its own choices.
  const [picks, setPicks] = useField<Record<string, WeaponPick>>('weapons', {}, isObject);
  const defaults = useMemo(() => defaultPicks(weapons), [weapons]);
  const pick = (w: AttackerWeapon): WeaponPick => picks[w.key] ?? defaults[w.key] ?? { on: false, profile: 0, count: w.count };
  const setPick = (w: AttackerWeapon, p: Partial<WeaponPick>) => setPicks((all) => ({ ...all, [w.key]: { ...pick(w), ...p } }));

  // ---- target: any unit from any faction
  const [savedFaction, setTargetFaction] = useField('targetFaction', homeFaction);
  const targetFaction = index.factions.some((x) => x.id === savedFaction) ? savedFaction : homeFaction;
  const [targetData, setTargetData] = useState<FactionData | null>(null);
  const [showLegends, setShowLegends] = useField('showLegends', false);
  useEffect(() => {
    let live = true;
    setTargetData(null);
    loadFaction(targetFaction).then((d) => live && setTargetData(d)).catch(() => live && setTargetData(null));
    return () => {
      live = false;
    };
  }, [targetFaction]);
  const targetSheets = useMemo(
    () => (targetData?.datasheets ?? []).filter((d) => d.models.length && (showLegends || !d.isLegends)).sort((a, b) => a.name.localeCompare(b.name)),
    [targetData, showLegends],
  );
  const [targetId, setTargetId] = useField('targetUnit', '');
  const targetDs: Datasheet | null =
    targetSheets.find((d) => d.id === targetId) ?? targetSheets.find((d) => !d.keywords.some((k) => /^fortification$/i.test(k.keyword))) ?? targetSheets[0] ?? null;
  const range = targetDs ? sizeRange(targetDs) : { min: 1, max: 1 };
  // 0 = the unit's smallest size.
  const [targetSize, setTargetSize] = useField('targetSize', 0);
  const models = Math.min(range.max, Math.max(range.min, targetSize || range.min));
  const leaders = useMemo(() => (targetDs ? (targetData?.datasheets ?? []).filter((d) => d.leads.includes(targetDs.id)) : []), [targetDs, targetData]);
  const [leaderId, setLeaderId] = useField('targetLeader', '');
  const chooseTarget = (id: string) => {
    setTargetId(id);
    setTargetSize(0);
    setLeaderId('');
  };
  const leader = leaders.find((d) => d.id === leaderId) ?? null;
  const [invuln, setInvuln] = useField<number | null>('invuln', null, isNumOrNull);
  const [fnp, setFnp] = useField<number | null>('fnp', null, isNumOrNull);
  const target = useMemo(() => (targetDs ? buildTarget(targetDs, { models, leader, invuln, fnp }) : null), [targetDs, models, leader, invuln, fnp]);

  // ---- detachment rules that always improve this unit's attacks against this target
  const [detRules, setDetRules] = useField('detachmentRules', true);
  // This list's detachment rules apply to its own units only.
  const listBonuses = useMemo(() => (source === 'list' && list && f ? listAttackBonuses(list, f) : []), [source, list, f]);
  // A list unit's keywords include those its list gives it (detachment, enhancement, wargear, chapter).
  const attackerKeywords = useMemo(() => {
    const keywordsOf = source === 'list' && list && f ? keywordLookup(list, f) : null;
    return new Set((attacker?.members ?? []).flatMap((m) => [...(keywordsOf ? keywordsOf(m.unit) : lowerKeywords(m.ds))]));
  }, [attacker, source, list, f]);
  // Conditional bonuses ticked as holding (keys from conditionKey).
  const [conditions, setConditions] = useField<string[]>('conditions', [], Array.isArray);
  const ticked = useMemo(() => new Set(conditions), [conditions]);
  const toggleCondition = (k: string, on: boolean) => setConditions((cur) => (on ? [...new Set([...cur, k])] : cur.filter((x) => x !== k)));
  const allBonuses = useMemo(() => [...unitBonusList, ...(detRules ? listBonuses : [])], [unitBonusList, detRules, listBonuses]);
  /** Bonuses this unit has in this phase, whatever the target (for the list under Attacker). */
  const shownBonuses = allBonuses.filter(
    (b) => (!b.kind || b.kind === phaseKind) && (!b.unitKeywords.length || b.unitKeywords.some((k) => attackerKeywords.has(k))),
  );
  const bonuses = useMemo(
    () => bonusesFor(allBonuses, attackerKeywords, sit.phase, target, ticked),
    [allBonuses, attackerKeywords, sit.phase, target, ticked],
  );
  const boosted = useMemo(() => applyAttackBonuses(phaseWeapons, sit, bonuses), [phaseWeapons, sit, bonuses]);

  // ---- weapons going into the simulation
  const chosen = useMemo(() => {
    const out: { w: Weapon; label: string; note?: string }[] = [];
    const skipped: string[] = [];
    for (const aw of boosted.weapons) {
      const p = pick(aw);
      if (!p.on || p.count <= 0) continue;
      const prof = aw.profiles[Math.min(p.profile, aw.profiles.length - 1)]!;
      const w = toWeapon(prof, p.count);
      if (!w) {
        skipped.push(`${prof.name} (profile not understood)`);
        continue;
      }
      if (w.kind === 'Ranged' && sit.distance != null && w.range != null && sit.distance > w.range) {
        skipped.push(`${prof.name} (out of range: ${w.range}")`);
        continue;
      }
      out.push({ w, label: `${p.count}× ${prof.name}` });
    }
    return { out, skipped };
  }, [boosted, picks, sit.distance]);

  const input = useDeferredValue({ chosen, target, sit: boosted.sit });
  const result = useMemo(() => {
    if (!input.target || !input.chosen.out.length) return null;
    return simulate(input.chosen.out.map((c) => c.w), input.target, input.sit, { trials: TRIALS });
  }, [input]);
  const stale = input.chosen !== chosen || input.target !== target || input.sit !== boosted.sit;

  const total = target ? targetModels(target) : 0;
  const totalWounds = target ? target.groups.reduce((s, g) => s + g.count * g.wounds, 0) : 0;
  const [chartOf, setChartOf] = useField<'models' | 'wounds'>('chartOf', 'wounds', (v) => v === 'models' || v === 'wounds');
  const [chartMode, setChartMode] = useField<'exactly' | 'atLeast'>('chartMode', 'exactly', (v) => v === 'exactly' || v === 'atLeast');
  const bars = result ? chartBars(chartOf === 'models' ? result.killedDist : result.woundsLostDist, chartMode) : [];
  const maxBar = chartMode === 'atLeast' ? 1 : Math.max(...bars.map((b) => b.p), 1e-9);
  const unitWord = chartOf === 'models' ? 'models destroyed' : 'wounds lost';

  return (
    <div className="combat-page">
      <header className="builder-head">
        <button className="ghost" onClick={onClose} title="Back">← {backLabel}</button>
        <h1 className="combat-title">Combat</h1>
        <span className="spacer" />
        <button className="ghost" onClick={onReset} title="Return every setting on this page to its default">Reset</button>
        <ThemeSwitcher />
      </header>

      <div className="combat-grid">
        <section className="card combat-attacker">
          <h2>Attacker</h2>
          <div className="seg" role="radiogroup" aria-label="Attacker from">
            {([['list', 'From a list'], ['any', 'Any faction']] as const).map(([v, text]) => (
              <button key={v} role="radio" aria-checked={source === v} className={source === v ? 'on' : ''} onClick={() => setSource(v)}>
                {text}
              </button>
            ))}
          </div>
          {source === 'list' && !usable.length ? (
            <p className="muted">Make a list with units to attack with them, or pick <b>Any faction</b>.</p>
          ) : (source === 'list' && !f) || (source === 'any' && !anyData) ? (
            <p className="muted">Loading…</p>
          ) : (
            <>
              {source === 'list' ? (
                <div className="combat-row">
                <ListSelect label="List" lists={usable} value={list?.id} factionName={factionName} set={(id) => { setListId(id); setAttackerUid(''); }} />
                <label className="field">
                  Unit
                  <select value={attacker?.uid ?? ''} onChange={(e) => setAttackerUid(e.target.value)}>
                    {attackers.map((a) => <option key={a.uid} value={a.uid}>{a.label}</option>)}
                  </select>
                </label>
                </div>
              ) : (
                <div className="combat-row">
                  <label className="field">
                    Faction
                    <select value={anyFactionId} onChange={(e) => { setAnyFaction(e.target.value); setAnyUnitId(''); setAnySize(0); }}>
                      {factions.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    Unit
                    <select value={anyDs?.id ?? ''} onChange={(e) => { setAnyUnitId(e.target.value); setAnySize(0); }}>
                      {anySheets.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </select>
                  </label>
                  {anyRange.max > anyRange.min && (
                    <label className="field">
                      Models
                      <input type="number" min={anyRange.min} max={anyRange.max} value={anyModels} onChange={(e) => setAnySize(Number(e.target.value) || 0)} />
                    </label>
                  )}
                  <p className="muted small">Default wargear; no Leaders, enhancements or detachment rules.</p>
                </div>
              )}
              <div className="seg" role="radiogroup" aria-label="Phase">
                {(['shooting', 'fight'] as const).map((ph) => (
                  <button key={ph} role="radio" aria-checked={sit.phase === ph} className={sit.phase === ph ? 'on' : ''} onClick={() => patch({ phase: ph })}>
                    {ph === 'shooting' ? 'Shooting' : 'Fight'}
                  </button>
                ))}
              </div>
              {!phaseWeapons.length && <p className="muted">This unit has no {phaseKind === 'Melee' ? 'melee' : 'ranged'} weapons.</p>}
              <ul className="combat-weapons">
                {phaseWeapons.map((aw) => {
                  const p = pick(aw);
                  return (
                    <li key={aw.key} className={p.on ? '' : 'off'}>
                      <label className="toggle">
                        <input type="checkbox" checked={p.on} onChange={(e) => setPick(aw, { on: e.target.checked })} />
                        <span>
                          {aw.baseName}
                          {attacker && attacker.members.length > 1 && <span className="muted small"> · {aw.unitName}</span>}
                        </span>
                      </label>
                      <input
                        className="count"
                        type="number"
                        min={0}
                        max={99}
                        value={p.count}
                        aria-label={`How many ${aw.baseName}`}
                        onChange={(e) => setPick(aw, { count: Math.max(0, Math.min(99, Number(e.target.value) || 0)) })}
                      />
                      {aw.profiles.length > 1 && (
                        <select className="profile" value={p.profile} aria-label={`${aw.baseName} profile`} onChange={(e) => setPick(aw, { profile: Number(e.target.value) })}>
                          {aw.profiles.map((pr, i) => <option key={pr.line} value={i}>{pr.name.slice(aw.baseName.length).replace(/^\s*[–-]\s*/, '') || pr.name}</option>)}
                        </select>
                      )}
                    </li>
                  );
                })}
              </ul>
              {phaseGrants.length > 0 && (
                <ul className="combat-grants small">
                  {phaseGrants.map((g, i) => <li key={i}>{grantText(g)}</li>)}
                </ul>
              )}
              {listBonuses.length > 0 && (
                <label className="toggle small">
                  <input type="checkbox" checked={detRules} onChange={(e) => setDetRules(e.target.checked)} />
                  <span>Detachment rules</span>
                </label>
              )}
              <BonusList bonuses={shownBonuses} ticked={ticked} toggle={toggleCondition} />
              {shownBonuses.length > 0 && target && (
                <p className="muted small">
                  {bonuses.length
                    ? `Against this target: ${bonuses.length} of these apply.`
                    : 'None of these apply against this target.'}
                </p>
              )}
              <p className="muted small">
                Counts come from the unit's wargear.{' '}
                {phaseKind === 'Melee' ? 'Each model normally fights with one melee weapon, so untick extras.' : 'Pistols only count for models with no other ranged weapon.'}
              </p>
            </>
          )}
        </section>

        <section className="card combat-target">
          <h2>Target</h2>
          <label className="field">
            Faction
            <select value={targetFaction} onChange={(e) => { setTargetFaction(e.target.value); chooseTarget(''); }}>
              {factions.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </label>
          <label className="field">
            Unit
            <select value={targetDs?.id ?? ''} disabled={!targetSheets.length} onChange={(e) => chooseTarget(e.target.value)}>
              {!targetData && <option>Loading…</option>}
              {targetSheets.map((d) => <option key={d.id} value={d.id}>{d.name}{d.isLegends ? ' (Legends)' : ''}</option>)}
            </select>
          </label>
          <label className="toggle small">
            <input type="checkbox" checked={showLegends} onChange={(e) => setShowLegends(e.target.checked)} /> Show Legends
          </label>
          <div className="combat-row">
            <label className="field">
              Models
              <input type="number" min={range.min} max={range.max} value={models} disabled={range.min === range.max} onChange={(e) => setTargetSize(Number(e.target.value))} />
            </label>
            <label className="field grow">
              Led by
              <select value={leaderId} disabled={!leaders.length} onChange={(e) => setLeaderId(e.target.value)}>
                <option value="">{leaders.length ? 'No Leader' : 'No Leaders available'}</option>
                {leaders.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
          </div>
          <div className="combat-row">
            <label className="field">
              Invulnerable save
              <select value={invuln ?? ''} onChange={(e) => setInvuln(e.target.value ? Number(e.target.value) : null)}>
                <option value="">Datasheet</option>
                {[2, 3, 4, 5, 6].map((v) => <option key={v} value={v}>{v}+</option>)}
              </select>
            </label>
            <label className="field">
              Feel No Pain
              <select value={fnp ?? ''} onChange={(e) => setFnp(e.target.value ? Number(e.target.value) : null)}>
                <option value="">Datasheet</option>
                {[2, 3, 4, 5, 6].map((v) => <option key={v} value={v}>{v}+</option>)}
              </select>
            </label>
          </div>
          {target && (
            <table className="combat-profiles">
              <thead><tr><th>Models</th><th>T</th><th>Sv</th><th>W</th><th>InSv</th><th>FNP</th></tr></thead>
              <tbody>
                {target.groups.map((g, i) => (
                  <tr key={i}>
                    <td>{g.count}× {g.name}{g.isCharacter ? <span className="muted small"> (Character)</span> : null}</td>
                    <td>{g.toughness}</td><td>{g.save}+</td><td>{g.wounds}</td><td>{g.invuln ? `${g.invuln}+` : '–'}</td><td>{g.fnp ? `${g.fnp}+` : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {target && leader && <p className="muted small">Wound rolls use the bodyguard's Toughness (T{targetToughness(target)}).</p>}
        </section>

        <section className="card combat-situation">
          <h2>Situation</h2>
          <div className="combat-checks">
            {sit.phase === 'shooting' && (
              <>
                <Check label="Within half range" hint="Rapid Fire, Melta" v={sit.halfRange} set={(v) => patch({ halfRange: v })} />
                <Check label="Remained stationary" hint="Heavy" v={sit.stationary} set={(v) => patch({ stationary: v })} />
                <Check label="Target in cover" v={sit.cover} set={(v) => patch({ cover: v })} />
                <Check label="Target not visible" hint="Indirect Fire" v={sit.indirect} set={(v) => patch({ indirect: v })} />
              </>
            )}
            {sit.phase === 'fight' && <Check label="Charged this turn" hint="Lance" v={sit.charged} set={(v) => patch({ charged: v })} />}
            <Check label="Lethal Hits" hint="all weapons" v={sit.lethalHits} set={(v) => patch({ lethalHits: v })} />
            <Check label="Devastating Wounds" hint="all weapons" v={sit.devastatingWounds} set={(v) => patch({ devastatingWounds: v })} />
          </div>
          <div className="combat-mods">
            {sit.phase === 'shooting' && (
              <label className="field">
                Distance (")
                <input
                  type="number"
                  min={0}
                  max={120}
                  value={sit.distance ?? ''}
                  placeholder="Any"
                  onChange={(e) => patch({ distance: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) })}
                />
              </label>
            )}
            <RerollSelect label="Re-roll hits" v={sit.rerollHits} set={(v) => patch({ rerollHits: v })} />
            <RerollSelect label="Re-roll wounds" v={sit.rerollWounds} set={(v) => patch({ rerollWounds: v })} />
            <label className="field">
              Critical hits on
              <select value={sit.critHitOn} onChange={(e) => patch({ critHitOn: Number(e.target.value) })}>
                {[6, 5, 4].map((v) => <option key={v} value={v}>{v}+</option>)}
              </select>
            </label>
            <label className="field">
              Sustained Hits
              <select value={sit.sustainedHits} onChange={(e) => patch({ sustainedHits: Number(e.target.value) })}>
                <option value={0}>Weapon's own</option>
                {[1, 2, 3].map((v) => <option key={v} value={v}>{v} (all weapons)</option>)}
              </select>
            </label>
            <Mod label="BS / WS" hint="+1 improves" v={sit.skillMod} set={(v) => patch({ skillMod: v })} />
            <Mod label="Hit roll" hint="max ±1 in total" v={sit.hitMod} set={(v) => patch({ hitMod: v })} />
            <Mod label="Wound roll" hint="max ±1 in total" v={sit.woundMod} set={(v) => patch({ woundMod: v })} />
            <Mod label="Attacks" v={sit.attacksMod} set={(v) => patch({ attacksMod: v })} />
            <Mod label="Strength" v={sit.strengthMod} set={(v) => patch({ strengthMod: v })} />
            <Mod label="AP" hint="−1 improves" v={sit.apMod} set={(v) => patch({ apMod: v })} />
            <Mod label="Damage" v={sit.damageMod} set={(v) => patch({ damageMod: v })} />
            <Mod label="Target's saves" v={sit.saveMod} set={(v) => patch({ saveMod: v })} />
          </div>
          <button className="ghost small" onClick={() => setSit({ ...DEFAULT_SITUATION, phase: sit.phase })}>Reset situation</button>
          <p className="muted small">
            Weapon abilities are applied automatically, including ones the unit's or its Leaders' abilities give its
            weapons, and detachment bonuses that always apply (both listed under Attacker). Other unit abilities, detachment
            rules, stratagems and auras aren't: set them with the modifiers above.
          </p>
        </section>

        <section className={`card combat-results ${stale ? 'stale' : ''}`} aria-live="polite">
          <h2>Results <span className="muted small">({TRIALS.toLocaleString()} simulated attacks)</span></h2>
          {!result || !target ? (
            <p className="muted">{!target ? 'Pick a target.' : 'Pick at least one weapon.'}</p>
          ) : (
            <>
              <div className="combat-headline">
                <div><b>{num(result.meanKilled)}</b><span className="muted small">of {total} {total === 1 ? 'model' : 'models'} destroyed (average)</span></div>
                <div><b>{pct(result.killedDist[total] ?? 0)}</b><span className="muted small">chance to destroy the unit</span></div>
                <div><b>{num(result.meanWoundsLost)}</b><span className="muted small">of {totalWounds} wounds lost (average)</span></div>
                <div>
                  <b>{percentile(result.woundsLostDist, 0.5)}</b>
                  <span className="muted small">
                    wounds lost (median) · 25th–75th percentile: {percentile(result.woundsLostDist, 0.25)}–{percentile(result.woundsLostDist, 0.75)}
                  </span>
                </div>
              </div>
              <div className="combat-chart-controls">
                <Seg label="Chart shows" value={chartOf} set={setChartOf} options={[['wounds', 'Wounds lost'], ['models', 'Models destroyed']]} />
                <Seg label="Chance of" value={chartMode} set={setChartMode} options={[['exactly', 'Exactly N'], ['atLeast', 'At least N']]} />
              </div>
              <div className={`combat-chart ${bars.length > 16 ? 'dense' : ''}`} role="img" aria-label={`Chance of ${chartMode === 'atLeast' ? 'at least' : 'exactly'} N ${unitWord}`}>
                {bars.map(({ k, p }) => (
                  <div key={k} className="bar-col" title={`${chartMode === 'atLeast' ? 'At least' : 'Exactly'} ${k} ${unitWord}: ${(p * 100).toFixed(1)}%`}>
                    <span className="bar-val">{p >= 0.005 ? `${Math.round(p * 100)}` : ''}</span>
                    <span className="bar" style={{ height: `${(p / maxBar) * 100}%` }} />
                    <span className="bar-label">{k}</span>
                  </div>
                ))}
              </div>
              <p className="muted small center">
                {chartMode === 'atLeast' ? 'At least' : 'Exactly'} N {unitWord} · % of attacks
              </p>
              <div className="combat-table-wrap">
                <table className="combat-table">
                  <thead>
                    <tr><th>Weapon</th><th>Attacks</th><th>Hits</th><th>Wounds</th><th>Unsaved</th><th>Damage</th><th>Destroyed</th></tr>
                  </thead>
                  <tbody>
                    {result.perWeapon.map((s, i) => (
                      <tr key={i}>
                        <td>{input.chosen.out[i]?.label}</td>
                        <td>{num(s.attacks)}</td>
                        <td>{num(s.hits)}</td>
                        <td>{num(s.wounds)}{s.mortal > 0 ? <span className="muted small"> ({num(s.mortal)} MW)</span> : null}</td>
                        <td>{num(s.unsaved)}</td>
                        <td>{num(s.damage)}</td>
                        <td>{num(s.kills)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="muted small">Weapons resolve in the order listed, so later weapons can run out of models to destroy.</p>
            </>
          )}
          {chosen.skipped.length > 0 && <p className="warn small">Not used: {chosen.skipped.join('; ')}</p>}
        </section>
      </div>
    </div>
  );
}

/**
 * Bars for a distribution indexed by value. "At least N" starts at 1 (at least 0 is
 * always 100%). Long tails of near-zero chances are trimmed.
 */
function chartBars(dist: number[], mode: 'exactly' | 'atLeast'): { k: number; p: number }[] {
  const atLeast = dist.map((_, k) => dist.slice(k).reduce((s, x) => s + x, 0));
  const all = dist.map((p, k) => ({ k, p: mode === 'atLeast' ? atLeast[k]! : p }));
  let last = dist.length - 1;
  if (dist.length > 21) while (last > 10 && atLeast[last]! < 0.0005) last--;
  return all.slice(mode === 'atLeast' ? 1 : 0, last + 1);
}

function Seg<T extends string>({ label, value, set, options }: { label: string; value: T; set: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="seg small" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => set(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}
