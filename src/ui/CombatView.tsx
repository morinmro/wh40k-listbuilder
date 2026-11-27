import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import type { DataIndex, Datasheet, FactionData } from '../shared/types.ts';
import type { ArmyList } from '../model/list.ts';
import type { FactionIndex } from '../model/faction.ts';
import { loadFaction } from '../data/load.ts';
import { DEFAULT_SITUATION, simulate, targetModels, targetToughness, type Reroll, type Situation, type Weapon } from '../combat/engine.ts';
import { attackerUnits, buildTarget, sizeRange, toWeapon, unitWeapons, type AttackerWeapon } from '../combat/units.ts';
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

const isPistol = (w: AttackerWeapon) => w.profiles.every((p) => /\bpistol\b/i.test(p.abilitiesHtml));

/**
 * Default picks: every weapon on. A model that has a Pistol and other ranged weapons
 * shoots the other weapons, so those models' pistols don't count by default.
 */
function defaultPicks(weapons: AttackerWeapon[]): Record<string, WeaponPick> {
  const out: Record<string, WeaponPick> = {};
  for (const w of weapons) {
    let count = w.count;
    if (w.kind === 'Ranged' && isPistol(w)) {
      // Only pistols on model types with no other ranged weapon.
      const hasOtherGun = (part: string) =>
        weapons.some((x) => x !== w && x.unitName === w.unitName && x.kind === 'Ranged' && !isPistol(x) && (x.parts.get(part) ?? 0) > 0);
      count = [...w.parts].reduce((s, [part, n]) => s + (hasOtherGun(part) ? 0 : n), 0);
    }
    out[w.key] = { on: count > 0, profile: 0, count: count > 0 ? count : w.count };
  }
  return out;
}

const pct = (p: number) => (p >= 0.995 ? '>99%' : p > 0 && p < 0.005 ? '<1%' : `${Math.round(p * 100)}%`);
const num = (v: number) => (Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2));

export function CombatView({ list, f, index, onClose }: Props) {
  const attackers = useMemo(() => attackerUnits(list, (id) => f.datasheets.get(id)), [list, f]);
  const [attackerUid, setAttackerUid] = useState(attackers[0]?.uid ?? '');
  const attacker = attackers.find((a) => a.uid === attackerUid) ?? attackers[0] ?? null;
  const [sit, setSit] = useState<Situation>(DEFAULT_SITUATION);
  const patch = (p: Partial<Situation>) => setSit((s) => ({ ...s, ...p }));

  const weapons = useMemo(() => (attacker ? attacker.members.flatMap((m) => unitWeapons(m.ds, m.unit)) : []), [attacker]);
  /** Ranged weapons in the Shooting phase, melee weapons in the Fight phase. */
  const phaseKind = sit.phase === 'fight' ? 'Melee' : 'Ranged';
  const phaseWeapons = useMemo(() => weapons.filter((w) => w.kind === phaseKind), [weapons, phaseKind]);
  const [picks, setPicks] = useState<Record<string, WeaponPick>>({});
  useEffect(() => setPicks(defaultPicks(weapons)), [weapons]);
  const pick = (w: AttackerWeapon): WeaponPick => picks[w.key] ?? { on: false, profile: 0, count: w.count };
  const setPick = (w: AttackerWeapon, p: Partial<WeaponPick>) => setPicks((all) => ({ ...all, [w.key]: { ...pick(w), ...p } }));

  // ---- target: any unit from any faction
  const factions = index.factions.filter((x) => x.datasheetCount > 0);
  const [targetFaction, setTargetFaction] = useState(list.factionId);
  const [targetData, setTargetData] = useState<FactionData | null>(null);
  const [showLegends, setShowLegends] = useState(false);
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
  const [targetId, setTargetId] = useState('');
  const targetDs: Datasheet | null =
    targetSheets.find((d) => d.id === targetId) ?? targetSheets.find((d) => !d.keywords.some((k) => /^fortification$/i.test(k.keyword))) ?? targetSheets[0] ?? null;
  const range = targetDs ? sizeRange(targetDs) : { min: 1, max: 1 };
  const [targetSize, setTargetSize] = useState(0);
  useEffect(() => setTargetSize(range.min), [targetDs?.id]);
  const models = Math.min(range.max, Math.max(range.min, targetSize || range.min));
  const leaders = useMemo(() => (targetDs ? (targetData?.datasheets ?? []).filter((d) => d.leads.includes(targetDs.id)) : []), [targetDs, targetData]);
  const [leaderId, setLeaderId] = useState('');
  useEffect(() => setLeaderId(''), [targetDs?.id]);
  const leader = leaders.find((d) => d.id === leaderId) ?? null;
  const [invuln, setInvuln] = useState<number | null>(null);
  const [fnp, setFnp] = useState<number | null>(null);
  const target = useMemo(() => (targetDs ? buildTarget(targetDs, { models, leader, invuln, fnp }) : null), [targetDs, models, leader, invuln, fnp]);

  // ---- weapons going into the simulation
  const chosen = useMemo(() => {
    const out: { w: Weapon; label: string; note?: string }[] = [];
    const skipped: string[] = [];
    for (const aw of phaseWeapons) {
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
  }, [phaseWeapons, picks, sit.distance]);

  const input = useDeferredValue({ chosen, target, sit });
  const result = useMemo(() => {
    if (!input.target || !input.chosen.out.length) return null;
    return simulate(input.chosen.out.map((c) => c.w), input.target, input.sit, { trials: TRIALS });
  }, [input]);
  const stale = input.chosen !== chosen || input.target !== target || input.sit !== sit;

  const total = target ? targetModels(target) : 0;
  const totalWounds = target ? target.groups.reduce((s, g) => s + g.count * g.wounds, 0) : 0;
  const maxBar = result ? Math.max(...result.killedDist) : 1;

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
            <select value={targetFaction} onChange={(e) => { setTargetFaction(e.target.value); setTargetId(''); }}>
              {factions.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </label>
          <label className="field">
            Unit
            <select value={targetDs?.id ?? ''} disabled={!targetSheets.length} onChange={(e) => setTargetId(e.target.value)}>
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
            <Mod label="Hit roll" v={sit.hitMod} set={(v) => patch({ hitMod: v })} />
            <Mod label="Wound roll" v={sit.woundMod} set={(v) => patch({ woundMod: v })} />
            <Mod label="Attacks" v={sit.attacksMod} set={(v) => patch({ attacksMod: v })} />
            <Mod label="Strength" v={sit.strengthMod} set={(v) => patch({ strengthMod: v })} />
            <Mod label="AP" hint="−1 improves" v={sit.apMod} set={(v) => patch({ apMod: v })} />
            <Mod label="Damage" v={sit.damageMod} set={(v) => patch({ damageMod: v })} />
            <Mod label="Target's saves" v={sit.saveMod} set={(v) => patch({ saveMod: v })} />
          </div>
          <button className="ghost small" onClick={() => setSit({ ...DEFAULT_SITUATION, phase: sit.phase })}>Reset situation</button>
          <p className="muted small">
            Weapon abilities are applied automatically. Unit abilities, detachment rules, stratagems and auras aren't: set
            them with the modifiers above.
          </p>
        </section>

        <section className={`card combat-results ${stale ? 'stale' : ''}`} aria-live="polite">
          <h2>Results <span className="muted small">({TRIALS.toLocaleString()} simulated attacks)</span></h2>
          {!result || !target ? (
            <p className="muted">{!target ? 'Pick a target.' : 'Pick at least one weapon.'}</p>
          ) : (
            <>
              <div className="combat-headline">
                <div><b>{num(result.meanKilled)}</b><span className="muted small">of {total} models destroyed (average)</span></div>
                <div><b>{pct(result.killedDist[total] ?? 0)}</b><span className="muted small">chance to destroy the unit</span></div>
                <div><b>{num(result.meanWoundsLost)}</b><span className="muted small">of {totalWounds} wounds lost (average)</span></div>
              </div>
              <div className="combat-chart" role="img" aria-label="Chance of each number of models destroyed">
                {result.killedDist.map((p, k) => (
                  <div key={k} className="bar-col" title={`${k} destroyed: ${(p * 100).toFixed(1)}% · at least ${k}: ${(result.killedDist.slice(k).reduce((s, x) => s + x, 0) * 100).toFixed(1)}%`}>
                    <span className="bar-val">{p >= 0.005 ? `${Math.round(p * 100)}` : ''}</span>
                    <span className="bar" style={{ height: `${(p / maxBar) * 100}%` }} />
                    <span className="bar-label">{k}</span>
                  </div>
                ))}
              </div>
              <p className="muted small center">Models destroyed · % of attacks</p>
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
