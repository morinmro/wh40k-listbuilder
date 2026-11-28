import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { isObject, useSaved } from './useSaved.ts';
import type { DataIndex, Datasheet, FactionData } from '../shared/types.ts';
import type { ArmyList } from '../model/list.ts';
import type { FactionIndex } from '../model/faction.ts';
import { loadFaction } from '../data/load.ts';
import { DEFAULT_SITUATION, percentile, simulate, targetModels, targetToughness, type Reroll, type Situation, type Weapon } from '../combat/engine.ts';
import { attackerUnits, attackerWeapons, buildTarget, defaultCount, grantText, lowerKeywords, sizeRange, toWeapon, type AttackerWeapon } from '../combat/units.ts';
import { applyAttackBonuses, bonusesFor, bonusText, listAttackBonuses } from '../combat/detachment.ts';
import { ThemeSwitcher } from './ThemeSwitcher.tsx';

interface Props {
  list: ArmyList;
  f: FactionIndex;
  index: DataIndex;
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

export function CombatView({ list, f, index, onClose }: Props) {
  const useField = useSaved(`combat:${list.id}`);
  const attackers = useMemo(() => attackerUnits(list, (id) => f.datasheets.get(id)), [list, f]);
  const [attackerUid, setAttackerUid] = useField('attacker', attackers[0]?.uid ?? '');
  const attacker = attackers.find((a) => a.uid === attackerUid) ?? attackers[0] ?? null;
  const [savedSit, setSit] = useField<Situation>('situation', DEFAULT_SITUATION, isObject);
  // Fill in any fields added since the situation was saved.
  const sit = useMemo(() => ({ ...DEFAULT_SITUATION, ...savedSit }), [savedSit]);
  const patch = (p: Partial<Situation>) => setSit((s) => ({ ...s, ...p }));

  const { weapons, grants } = useMemo(() => (attacker ? attackerWeapons(attacker.members) : { weapons: [], grants: [] }), [attacker]);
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
  const factions = index.factions.filter((x) => x.datasheetCount > 0);
  const [savedFaction, setTargetFaction] = useField('targetFaction', list.factionId);
  const targetFaction = index.factions.some((x) => x.id === savedFaction) ? savedFaction : list.factionId;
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
  const listBonuses = useMemo(() => listAttackBonuses(list, f), [list, f]);
  const attackerKeywords = useMemo(() => new Set((attacker?.members ?? []).flatMap((m) => [...lowerKeywords(m.ds)])), [attacker]);
  const bonuses = useMemo(
    () => (detRules ? bonusesFor(listBonuses, attackerKeywords, sit.phase, target) : []),
    [detRules, listBonuses, attackerKeywords, sit.phase, target],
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
        <button className="ghost" onClick={onClose} title="Back to the list">← {list.name}</button>
        <h1 className="combat-title">Combat</h1>
        <span className="spacer" />
        <ThemeSwitcher />
      </header>

      <div className="combat-grid">
        <section className="card combat-attacker">
          <h2>Attacker</h2>
          {!attackers.length ? (
            <p className="muted">Add units to the list to attack with them.</p>
          ) : (
            <>
              <label className="field">
                Unit
                <select value={attacker?.uid ?? ''} onChange={(e) => setAttackerUid(e.target.value)}>
                  {attackers.map((a) => <option key={a.uid} value={a.uid}>{a.label}</option>)}
                </select>
              </label>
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
                <>
                  <label className="toggle small">
                    <input type="checkbox" checked={detRules} onChange={(e) => setDetRules(e.target.checked)} />
                    <span>Detachment rules</span>
                  </label>
                  {detRules && (
                    <ul className="combat-grants small">
                      {bonuses.length ? bonuses.map((b, i) => <li key={i}>{bonusText(b)}</li>) : <li>None apply to this unit against this target.</li>}
                    </ul>
                  )}
                </>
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

function Check({ label, hint, v, set }: { label: string; hint?: string; v: boolean; set: (v: boolean) => void }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={v} onChange={(e) => set(e.target.checked)} />
      {label}
      {hint && <span className="muted small">({hint})</span>}
    </label>
  );
}

function RerollSelect({ label, v, set }: { label: string; v: Reroll; set: (v: Reroll) => void }) {
  return (
    <label className="field">
      {label}
      <select value={v} onChange={(e) => set(e.target.value as Reroll)}>
        <option value="none">No</option>
        <option value="ones">Ones</option>
        <option value="failed">Failed</option>
      </select>
    </label>
  );
}

function Mod({ label, hint, v, set }: { label: string; hint?: string; v: number; set: (v: number) => void }) {
  return (
    <label className="field">
      <span>{label}{hint && <span className="small"> ({hint})</span>}</span>
      <span className="stepper">
        <button type="button" className="ghost" aria-label={`${label} minus 1`} onClick={() => set(v - 1)}>−</button>
        <output>{v > 0 ? `+${v}` : v}</output>
        <button type="button" className="ghost" aria-label={`${label} plus 1`} onClick={() => set(v + 1)}>+</button>
      </span>
    </label>
  );
}
