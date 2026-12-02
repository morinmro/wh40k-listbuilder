import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { DataIndex } from '../shared/types.ts';
import type { ArmyList } from '../model/list.ts';
import type { FactionIndex } from '../model/faction.ts';
import { listPoints } from '../model/points.ts';
import { DEFAULT_SITUATION, abilityText, diceText, type Situation, type Weapon } from '../combat/engine.ts';
import {
  MATCH_TRIALS, armySummary, entryOptions, listAttackers, listTargets, matchJobs, optionedPairing, pointsRemoved, woundShare,
  type AttackerOptions, type DefenderOptions, type MatchCell, type MatchJob, type MatchTarget, type OptionsByUnit, type Phase,
} from '../combat/matchup.ts';
import { ArmyRulesPicker, BonusList, Check, ListSelect, Mod, RerollSelect } from './controls.tsx';
import { grantText } from '../combat/units.ts';
import { bonusText, listAttackBonuses, type AttackBonus } from '../combat/bonuses.ts';
import { isObject, useSaved } from './useSaved.ts';
import { ThemeSwitcher } from './ThemeSwitcher.tsx';
import { useFactionIndex } from './useFactionIndex.ts';
import { useResettable } from './useResettable.ts';
import { hasImperatives, type ArmyRuleChoices } from '../combat/armyRules.ts';

interface Props {
  lists: ArmyList[];
  index: DataIndex;
  /** Opened from a list: it attacks first. */
  attackerId?: string;
  /** Where the back button goes ("Lists", or the list's name). */
  backLabel: string;
  onClose: () => void;
  /** Opens a list in the builder. */
  onOpenList?: (id: string) => void;
}

type Metric = 'wounds' | 'models' | 'destroy';


type PerPhase<T> = Partial<Record<Phase, OptionsByUnit<T>>>;
/** Shared empty value, so an unset phase doesn't make a new object (and new jobs) each render. */
const NO_OPTIONS: OptionsByUnit<never> = {};
const NO_RULES: ArmyRuleChoices = {};

const pct = (p: number) => (p >= 0.995 ? '>99%' : p > 0 && p < 0.005 ? '<1%' : `${Math.round(p * 100)}%`);
/** "75 pts", or "75–85 pts" for identical units whose repeat copies cost more. */
const ptsText = (t: MatchTarget) => {
  const lo = Math.min(...t.pointsEach);
  const hi = Math.max(...t.pointsEach);
  return lo === hi ? `${lo} pts` : `${lo}–${hi} pts`;
};
const num = (v: number) => (Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2));

/** List vs List, with a Reset that returns every setting to its default. */
export function MatchupView(props: Props) {
  const { key, reset } = useResettable('matchup');
  return <MatchupPage key={key} {...props} onReset={reset} />;
}

function MatchupPage({ lists, index, attackerId: openWith, backLabel, onClose, onOpenList, onReset }: Props & { onReset: () => void }) {
  const useField = useSaved('matchup');
  const usable = lists.filter((l) => l.units.length);
  const factionName = (id: string) => index.factions.find((x) => x.id === id)?.name ?? id;
  // The two lists: chosen in drop-downs, remembered; opened from a list, it attacks.
  const [savedAtt, setAttId] = useField('attackerList', '');
  const [savedDef, setDefId] = useField('defenderList', '');
  // Until the saved choice catches up, the list it was opened from attacks.
  const opening = useRef(openWith);
  useEffect(() => {
    if (!openWith) return;
    // The list it was opened from was the defender: the previous attacker defends instead.
    if (savedDef === openWith && savedAtt && savedAtt !== openWith) setDefId(savedAtt);
    setAttId(openWith);
    opening.current = undefined;
    // Only when opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openWith]);
  const attList = usable.find((l) => l.id === (opening.current ?? savedAtt)) ?? usable[0] ?? null;
  const defList = usable.find((l) => l.id === savedDef) ?? usable.find((l) => l.id !== attList?.id) ?? attList;
  const swap = () => {
    setAttId(defList?.id ?? '');
    setDefId(attList?.id ?? '');
  };

  const [phase, setPhase] = useField<Phase>('phase', 'shooting', (v) => v === 'shooting' || v === 'fight');
  const [halfRange, setHalfRange] = useField('halfRange', false);
  const [stationary, setStationary] = useField('stationary', false);
  const [cover, setCover] = useField('cover', false);
  const [charged, setCharged] = useField('charged', false);
  const [combine, setCombine] = useField('combine', true);
  const [detRules, setDetRules] = useField('detachmentRules', true);
  /** Conditional detachment rules ticked for the whole attacking army (keys from `conditionKey`). */
  const [pageConditions, setPageConditions] = useField<string[]>('detachmentConditions', [], Array.isArray);
  // Army rules that need a choice (e.g. the Doctrina Imperative), by list: they follow the
  // list when attacker and defender are swapped or changed.
  const [rulesByList, setRulesByList] = useField<Record<string, ArmyRuleChoices>>('armyRules', {}, isObject);
  const attRules = (attList && rulesByList[attList.id]) || NO_RULES;
  const defRules = (defList && rulesByList[defList.id]) || NO_RULES;
  const setRules = (l: ArmyList | null) => (v: ArmyRuleChoices) => l && setRulesByList((all) => ({ ...all, [l.id]: v }));
  const setAttRules = setRules(attList);
  const setDefRules = setRules(defList);
  const [metric, setMetric] = useField<Metric>('metric', 'wounds', (v) => v === 'wounds' || v === 'models' || v === 'destroy');
  // Per-unit options, per phase, by unit uid (combined entries write all their units).
  const [attOptsAll, setAttOptsAll] = useField<PerPhase<AttackerOptions>>('attackerOptions', {}, isObject);
  const [defOptsAll, setDefOptsAll] = useField<PerPhase<DefenderOptions>>('defenderOptions', {}, isObject);
  const attOpts = attOptsAll[phase] ?? NO_OPTIONS;
  const defOpts = defOptsAll[phase] ?? NO_OPTIONS;
  const [editing, setEditing] = useState<{ side: 'att' | 'def'; uid: string } | null>(null);
  const writeOpts = <T extends object>(set: (fn: (all: PerPhase<T>) => PerPhase<T>) => void, uids: string[], next: T | null) =>
    set((all) => {
      const cur = { ...(all[phase] ?? {}) };
      for (const u of uids) {
        if (next && Object.keys(next).length) cur[u] = next;
        else delete cur[u];
      }
      return { ...all, [phase]: cur };
    });
  const clearPhase = <T,>(set: (fn: (all: PerPhase<T>) => PerPhase<T>) => void) => set((all) => ({ ...all, [phase]: {} }));
  const sit: Situation = useMemo(
    () => ({ ...DEFAULT_SITUATION, phase, halfRange, stationary, cover, charged }),
    [phase, halfRange, stationary, cover, charged],
  );

  // Each list's faction data (for its datasheets and points).
  const attF = useFactionIndex(attList?.factionId);
  const defF = useFactionIndex(defList?.factionId);

  const attackers = useMemo(
    () => (attList && attF ? listAttackers(attList, attF, combine, detRules, attRules) : []),
    [attList, attF, combine, detRules, attRules],
  );
  const targets = useMemo(() => (defList && defF ? listTargets(defList, defF, combine, defRules) : []), [defList, defF, combine, defRules]);
  /** Does the list have units with the Doctrina Imperatives ability? */
  const imperatives = (l: ArmyList | null, lf: FactionIndex | null) =>
    !!l && !!lf && hasImperatives(l.units.map((u) => lf.datasheets.get(u.datasheetId)).filter((d) => !!d));
  const attImperatives = imperatives(attList, attF);
  const defImperatives = imperatives(defList, defF);
  const side = (l: ArmyList | null, lf: FactionIndex | null) => ({ name: l?.name ?? '—', points: l && lf ? listPoints(l, lf) : null });
  const attSide = side(attList, attF);
  const defSide = side(defList, defF);
  const sideText = (x: { name: string; points: number | null }) => (x.points == null ? '' : ` (${x.points} pts)`);
  const jobs = useMemo(
    () => matchJobs(attackers, targets, sit, attOpts, defOpts, pageConditions),
    [attackers, targets, sit, attOpts, defOpts, pageConditions],
  );

  // Run each pairing in a background worker; results fill in as they arrive. Pairings
  // whose inputs haven't changed reuse their earlier result, so changing one unit's
  // options only re-runs that unit's row or column.
  const cache = useRef(new Map<string, MatchCell>());
  const [cells, setCells] = useState<(MatchCell | undefined)[]>([]);
  const [running, setRunning] = useState(false);
  useEffect(() => {
    const T = targets.length;
    const known: (MatchCell | undefined)[] = [];
    const todo: MatchJob[] = [];
    for (const j of jobs) {
      const c = cache.current.get(j.key);
      if (c) known[j.a * T + j.t] = { ...c, a: j.a, t: j.t };
      else todo.push(j);
    }
    setCells(known);
    if (!todo.length) {
      setRunning(false);
      return;
    }
    if (cache.current.size > 20000) cache.current.clear();
    setRunning(true);
    const keyAt = new Map(todo.map((j) => [`${j.a}:${j.t}`, j.key]));
    const worker = new Worker(new URL('../combat/matchup.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ cells: MatchCell[]; done: boolean }>) => {
      for (const c of e.data.cells) {
        const k = keyAt.get(`${c.a}:${c.t}`);
        if (k) cache.current.set(k, c);
      }
      setCells((prev) => {
        const next = prev.slice();
        for (const c of e.data.cells) next[c.a * T + c.t] = c;
        return next;
      });
      if (e.data.done) {
        setRunning(false);
        worker.terminate();
      }
    };
    worker.postMessage({ jobs: todo });
    return () => {
      worker.terminate();
      setRunning(false);
    };
  }, [jobs]);

  const cell = (a: number, t: number) => cells[a * targets.length + t];
  /** 0–1, for the cell's colour. */
  const value = (c: MatchCell, tg: MatchTarget) =>
    metric === 'destroy' ? c.destroyChance : metric === 'models' ? (tg.models ? c.meanKilled / tg.models : 0) : woundShare(c, tg);
  const cellText = (c: MatchCell, tg: MatchTarget) => (metric === 'models' ? num(c.meanKilled) : pct(value(c, tg)));
  const doneCount = cells.filter(Boolean).length;
  const complete = !running && jobs.length > 0 && doneCount === jobs.length;
  const summary = complete ? armySummary(attackers, targets, cell) : null;
  const copyLabel = (tg: MatchTarget, copy: number) => (tg.copies > 1 ? `${tg.label.replace(/ ×d+$/, '')} (unit ${copy + 1} of ${tg.copies})` : tg.label);
  const [selected, setSelected] = useState<{ a: number; t: number } | null>(null);
  const [showLoadout, setShowLoadout] = useField('showLoadout', false);
  useEffect(() => setSelected(null), [attList?.id, defList?.id, phase, combine]);

  const bestTargets = attackers.map((att, a) => ({
    att,
    picks: targets
      .map((tg, t) => ({ tg, c: cell(a, t) }))
      .filter((x): x is { tg: MatchTarget; c: MatchCell } => !!x.c && !x.c.none)
      .sort((x, y) => pointsRemoved(y.c, y.tg) - pointsRemoved(x.c, x.tg))
      .slice(0, 3),
  }));
  const threats = targets.map((tg, t) => ({
    tg,
    picks: attackers
      .map((att, a) => ({ att, c: cell(a, t) }))
      .filter((x): x is { att: (typeof attackers)[number]; c: MatchCell } => !!x.c && !x.c.none)
      .sort((x, y) => y.c.destroyChance - x.c.destroyChance || woundShare(y.c, tg) - woundShare(x.c, tg))
      .slice(0, 3),
  }));

  const sel = selected && cell(selected.a, selected.t);
  const selAtt = selected ? attackers[selected.a] : undefined;
  const selTg = selected ? targets[selected.t] : undefined;
  const selPair = selAtt && selTg ? optionedPairing(selAtt, selTg, sit, attOpts, defOpts, pageConditions) : null;
  const selWeapons = selPair?.weapons ?? [];
  /** Detachment attack bonuses the attacking list has (whichever units they apply to). */
  const sideBonuses: AttackBonus[] = useMemo(() => {
    const kind = phase === 'fight' ? 'Melee' : 'Ranged';
    return detRules && attList && attF ? listAttackBonuses(attList, attF).filter((b) => !b.kind || b.kind === kind) : [];
  }, [attList, attF, detRules, phase]);
  const pageTicked = useMemo(() => new Set(pageConditions), [pageConditions]);
  const togglePage = (k: string, on: boolean) => setPageConditions((cur) => (on ? [...new Set([...cur, k])] : cur.filter((x) => x !== k)));
  const selGrants = (selAtt?.grants ?? []).filter((g) => !g.kind || g.kind === (phase === 'fight' ? 'Melee' : 'Ranged'));
  const phaseWord = phase === 'fight' ? 'melee' : 'ranged';
  const hasAtt = (x: { uid: string; uids?: string[] }) => Object.keys(entryOptions(attOpts, x.uid, x.uids)).length > 0;
  const hasDef = (x: { uid: string; uids?: string[] }) => Object.keys(entryOptions(defOpts, x.uid, x.uids)).length > 0;
  const editAtt = editing?.side === 'att' ? attackers.find((x) => x.uid === editing.uid) : undefined;
  const editDef = editing?.side === 'def' ? targets.find((x) => x.uid === editing.uid) : undefined;
  const optCount = attackers.filter(hasAtt).length + targets.filter(hasDef).length;
  const toggleEdit = (side: 'att' | 'def', uid: string) => setEditing((e) => (e?.side === side && e.uid === uid ? null : { side, uid }));

  return (
    <div className="combat-page">
      <header className="builder-head">
        <button className="ghost" onClick={onClose} title="Back">← {backLabel}</button>
        <h1 className="combat-title">List vs List</h1>
        <span className="spacer" />
        <button className="ghost" onClick={onReset} title="Return every setting on this page to its default">Reset</button>
        <ThemeSwitcher />
      </header>

      <div className="matchup">
        <section className="card matchup-controls">
          <div className="matchup-control-row">
            <ListSelect label="Attacker" lists={usable} value={attList?.id} factionName={factionName} set={setAttId} onOpen={onOpenList} />
            <button className="ghost swap-lists" onClick={swap} disabled={!attList || !defList} title="Swap attacker and defender" aria-label="Swap attacker and defender">⇄</button>
            <ListSelect label="Defender" lists={usable} value={defList?.id} factionName={factionName} set={setDefId} onOpen={onOpenList} />
            <div className="combat-checks">
              {phase === 'shooting' ? (
                <>
                  <Check label="Within half range" v={halfRange} set={setHalfRange} />
                  <Check label="Remained stationary" v={stationary} set={setStationary} />
                  <Check label="Targets in cover" v={cover} set={setCover} />
                </>
              ) : (
                <Check label="Charged this turn" v={charged} set={setCharged} />
              )}
              <Check label="Combine identical units" v={combine} set={setCombine} />
              <Check label="Detachment rules" v={detRules} set={setDetRules} />
            </div>
          </div>
          {(attImperatives || defImperatives) && (
            <div className="army-rules-row">
              {attImperatives && <ArmyRulesPicker side="Attacker" v={attRules} set={setAttRules} />}
              {defImperatives && <ArmyRulesPicker side="Defender" v={defRules} set={setDefRules} />}
            </div>
          )}
          {sideBonuses.length > 0 && <BonusList bonuses={sideBonuses} ticked={pageTicked} toggle={togglePage} />}
          <p className="muted small">
            Every unit of <b>{attSide.name}</b>{sideText(attSide)} attacks every unit of <b>{defSide.name}</b>{sideText(defSide)}, {MATCH_TRIALS.toLocaleString()} simulated
            attacks each. Shooting uses every ranged weapon (pistols only on models with no other gun) in its best mode for each
            target; in the Fight phase each model uses its best melee weapon for the target. Everything is assumed in range and
            visible. Weapons get the abilities their unit's or Leaders' abilities give them (e.g. Sustained Hits from a Leader),
            and <b>Detachment rules</b> adds the attacking army's detachment bonuses that always apply (listed above when there
            are any). Targets get the invulnerable saves, Save, Wounds and Feel No Pain their wargear gives (e.g. storm shields);
            other unit abilities, detachment rules, stratagems and conditional effects aren't included.
          </p>
        </section>

        <section className="card matchup-matrix">
          <div className="matchup-matrix-head">
            <div className="seg small matchup-phase" role="radiogroup" aria-label="Phase">
              {(['shooting', 'fight'] as const).map((ph) => (
                <button key={ph} role="radio" aria-checked={phase === ph} className={phase === ph ? 'on' : ''} onClick={() => setPhase(ph)}>
                  {ph === 'shooting' ? 'Shooting' : 'Fight'}
                </button>
              ))}
            </div>
            <h2>
              Combat Results: {phase === 'shooting' ? 'Shooting' : 'Fighting'}{' '}
              <span className="muted small">
                {running ? `simulating… ${doneCount}/${jobs.length}` : jobs.length ? `${jobs.length} pairings` : ''}
              </span>
            </h2>
            <div className="seg small" role="radiogroup" aria-label="Cells show">
              {([['wounds', 'Wounds lost'], ['models', 'Models destroyed'], ['destroy', 'Chance to destroy']] as const).map(([v, text]) => (
                <button key={v} role="radio" aria-checked={metric === v} className={metric === v ? 'on' : ''} onClick={() => setMetric(v)}>
                  {text}
                </button>
              ))}
            </div>
          </div>
          {!attList || !defList ? (
            <p className="muted">Make a list with units to compare.</p>
          ) : !attF || !defF ? (
            <p className="muted">Loading…</p>
          ) : !attackers.length || !targets.length ? (
            <p className="muted">Both lists need units.</p>
          ) : (
            <>
              {editAtt && (
                <AttackerPanel
                  label={editAtt.label}
                  copies={editAtt.copies}
                  phase={phase}
                  page={sit}
                  v={entryOptions(attOpts, editAtt.uid, editAtt.uids)}
                  set={(next) => writeOpts(setAttOptsAll, editAtt.uids ?? [editAtt.uid], next)}
                  // Its own bonuses, and conditional detachment ones it qualifies for (e.g. "while affected by an Order").
                  bonuses={(editAtt.bonuses ?? []).filter(
                    (b) =>
                      (!b.kind || b.kind === (phase === 'fight' ? 'Melee' : 'Ranged')) &&
                      (!b.unitKeywords.length || (!!b.condition && b.unitKeywords.some((k) => editAtt.keywords?.has(k)))),
                  )}
                  armyTicked={pageTicked}
                  onClose={() => setEditing(null)}
                />
              )}
              {editDef && (
                <DefenderPanel
                  label={editDef.label}
                  copies={editDef.copies}
                  phase={phase}
                  page={sit}
                  v={entryOptions(defOpts, editDef.uid, editDef.uids)}
                  set={(next) => writeOpts(setDefOptsAll, editDef.uids ?? [editDef.uid], next)}
                  onClose={() => setEditing(null)}
                />
              )}
              {optCount > 0 && !editing && (
                <p className="muted small">
                  {optCount} unit{optCount === 1 ? ' has its' : 's have their'} own {phase === 'fight' ? 'Fight' : 'Shooting'} options (marked with a dot).{' '}
                  <button className="link" onClick={() => { clearPhase(setAttOptsAll); clearPhase(setDefOptsAll); }}>Clear all</button>
                </p>
              )}
              <div className="matchup-table-wrap">
                <table className="matchup-table">
                  <thead>
                    <tr>
                      <th className="corner"><span className="muted small">Attacker ↓ <b>{attSide.name}</b><br />Target → <b>{defSide.name}</b></span></th>
                      {targets.map((tg) => (
                        <th key={tg.uid} className={`col-head ${editDef === tg ? 'editing' : ''}`} title={`${tg.label} · ${ptsText(tg)}${tg.copies > 1 ? ' each' : ''} · ${tg.wounds} wounds${tg.copies > 1 ? ' each' : ''}`}>
                          <span>{tg.label}</span>
                          <OptButton set={hasDef(tg)} label={`Options for ${tg.label} as a target`} onClick={() => toggleEdit('def', tg.uid)} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {attackers.map((att, a) => (
                      <tr key={att.uid}>
                        <th className={`row-head ${editAtt === att ? 'editing' : ''}`} title={att.label}>
                          <div className="head-line">
                            <span className="head-label">{att.label}</span>
                            <OptButton set={hasAtt(att)} label={`Options for ${att.label} as an attacker`} onClick={() => toggleEdit('att', att.uid)} />
                          </div>
                        </th>
                        {targets.map((tg, t) => {
                          const c = cell(a, t);
                          const v = c && !c.none ? value(c, tg) : 0;
                          const isSel = selected?.a === a && selected.t === t;
                          return (
                            <td key={tg.uid} className={isSel ? 'sel' : ''}>
                              <button
                                className="matchup-cell"
                                style={{ '--heat': `${Math.round(Math.min(1, v) * 100)}%` } as CSSProperties}
                                disabled={!c || c.none}
                                title={
                                  !c ? 'Simulating…' : c.none ? `No ${phaseWord} weapons`
                                    : `${att.label} → ${tg.label}\n${num(c.meanWoundsLost)} of ${tg.wounds} wounds lost (median ${c.median}, 25th–75th ${c.p25}–${c.p75})\n${num(c.meanKilled)} of ${tg.models} models destroyed\n${pct(c.destroyChance)} chance to destroy`
                                }
                                onClick={() => setSelected(isSel ? null : { a, t })}
                              >
                                {!c ? '…' : c.none ? '–' : cellText(c, tg)}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="muted small">
                {metric === 'wounds'
                  ? 'Average share of the target unit’s wounds lost.'
                  : metric === 'models'
                    ? 'Average number of the target unit’s models destroyed (shaded by the share of the unit).'
                    : 'Chance to destroy the whole target unit.'} Click a
                cell for details.{combine && ' Identical units share a row or column (×N); figures are for one of them.'}
              </p>
              {sel && selAtt && selTg && (
                <div className="matchup-detail">
                  <h3>{selAtt.label} → {selTg.label}</h3>
                  {sel.none ? (
                    <p className="muted">No {phaseWord} weapons.</p>
                  ) : (
                    <>
                      <div className="combat-headline">
                        <div><b>{num(sel.meanWoundsLost)}</b><span className="muted small">of {selTg.wounds} wounds lost (average) · median {sel.median}, 25th–75th {sel.p25}–{sel.p75}</span></div>
                        <div><b>{num(sel.meanKilled)}</b><span className="muted small">of {selTg.models} models destroyed (average)</span></div>
                        <div><b>{pct(sel.destroyChance)}</b><span className="muted small">chance to destroy the unit</span></div>
                        <div><b>{Math.round(pointsRemoved(sel, selTg))}</b><span className="muted small">of {ptsText(selTg)} removed (by wounds lost){selTg.copies > 1 ? ', per unit' : ''}</span></div>
                      </div>
                      <p className="small loadout-line">
                        <span><span className="muted">Weapons: </span>{selWeapons.map((w) => `${w.count}× ${w.name}`).join(', ')}</span>
                        <button className="ghost small" aria-expanded={showLoadout} onClick={() => setShowLoadout(!showLoadout)}>
                          {showLoadout ? 'Hide weapon profiles' : 'Show weapon profiles'}
                        </button>
                      </p>
                      {showLoadout && selPair && <LoadoutTable weapons={selWeapons} sit={selPair.sit} melee={phase === 'fight'} />}
                      {selGrants.map((g, i) => <p key={i} className="small muted">{grantText(g)}</p>)}
                      {selPair?.bonuses.map((b, i) => <p key={`b${i}`} className="small muted">{bonusText(b)}</p>)}
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </section>

        {targets.length > 0 && attackers.length > 0 && (
          <>
            <section className="card matchup-summary">
              <h2>Army summary <span className="muted small">one {phase === 'shooting' ? 'Shooting' : 'Fight'} phase, every unit attacking</span></h2>
              {!summary ? (
                <p className="muted">{running ? 'Waiting for the simulations…' : 'Nothing to show.'}</p>
              ) : (
                <>
                  <div className="combat-headline">
                    <div>
                      <b>{Math.round(summary.points)}</b>
                      <span className="muted small">of {summary.totalPoints} pts of {defSide.name} removed (expected)</span>
                    </div>
                    <div>
                      <b>{pct(summary.totalPoints ? summary.points / summary.totalPoints : 0)}</b>
                      <span className="muted small">of the army{summary.idle ? ` · ${summary.idle} unit${summary.idle === 1 ? '' : 's'} with nothing to attack` : ''}</span>
                    </div>
                  </div>
                  <div className="combat-table-wrap">
                    <table className="combat-table">
                      <thead><tr><th>Attacker</th><th>Target</th><th>Wounds</th><th>Points</th></tr></thead>
                      <tbody>
                        {summary.assignments.map((x, i) => (
                          <tr key={i}>
                            <td>{attackers[x.a]!.label.replace(/ ×d+$/, '')}</td>
                            <td>{copyLabel(targets[x.t]!, x.targetCopy)}</td>
                            <td>{pct(x.share)}</td>
                            <td>{Math.round(x.points)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="muted small">
                    Each unit attacks one target with all its weapons. Units pick in turn, each taking the attack that removes the most
                    points not already removed by earlier picks. Points count by share of wounds lost, so a unit at half wounds counts
                    half. This adds averages, so it's a rough guide rather than a simulation of the whole phase.
                  </p>
                </>
              )}
            </section>
            <section className="card matchup-list matchup-best">
              <h2>Best targets <span className="muted small">most points removed</span></h2>
              <ul>
                {bestTargets.map(({ att, picks }) => (
                  <li key={att.uid}>
                    <div className="matchup-list-name">{att.label}</div>
                    {picks.length ? (
                      <ol>
                        {picks.map(({ tg, c }) => (
                          <li key={tg.uid}>
                            {tg.label} <span className="muted small">· {Math.round(pointsRemoved(c, tg))} pts · {pct(woundShare(c, tg))} wounds · {pct(c.destroyChance)} destroy</span>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <p className="muted small">{running ? 'Simulating…' : `No ${phaseWord} weapons.`}</p>
                    )}
                  </li>
                ))}
              </ul>
            </section>
            <section className="card matchup-list matchup-threats">
              <h2>Biggest threats <span className="muted small">most likely to destroy each target</span></h2>
              <ul>
                {threats.map(({ tg, picks }) => (
                  <li key={tg.uid}>
                    <div className="matchup-list-name">{tg.label} <span className="muted small">{ptsText(tg)}{tg.copies > 1 ? ' each' : ''}</span></div>
                    {picks.length ? (
                      <ol>
                        {picks.map(({ att, c }) => (
                          <li key={att.uid}>
                            {att.label} <span className="muted small">· {pct(c.destroyChance)} destroy · {pct(woundShare(c, tg))} wounds</span>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <p className="muted small">{running ? 'Simulating…' : 'Nothing can damage it.'}</p>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>
    </div>
  );
}


/** The weapon profiles the simulation uses, with BS/WS, Strength and AP changes from bonuses shown in place. */
function LoadoutTable({ weapons, sit, melee }: { weapons: Weapon[]; sit: Situation; melee: boolean }) {
  const changed = (base: string, now: string) => (base === now ? now : <span className="mod-stat" title={`${base} on the datasheet`}>{now}</span>);
  const skill = (s: number | null) => (s == null ? 'N/A' : `${s}+`);
  const ap = (v: number) => String(v);
  return (
    <div className="combat-table-wrap">
      <table className="combat-table loadout-table">
        <thead>
          <tr><th>Weapon</th><th>Range</th><th>A</th><th>{melee ? 'WS' : 'BS'}</th><th>S</th><th>AP</th><th>D</th><th>Abilities</th></tr>
        </thead>
        <tbody>
          {weapons.map((w, i) => (
            <tr key={i}>
              <td>{w.count}× {w.name}</td>
              <td>{w.range == null ? 'Melee' : `${w.range}"`}</td>
              <td>{diceText(w.attacks)}</td>
              <td>{changed(skill(w.skill), skill(w.skill == null ? null : Math.max(2, w.skill - sit.skillMod)))}</td>
              <td>{changed(String(w.strength), String(w.strength + sit.strengthMod))}</td>
              <td>{changed(ap(w.ap), ap(w.ap + sit.apMod))}</td>
              <td>{diceText(w.damage)}</td>
              <td className="loadout-abilities">{w.abilities.map(abilityText).join(', ') || '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function OptButton({ set, label, onClick }: { set: boolean; label: string; onClick: () => void }) {
  return (
    <button className={`opt-btn ${set ? 'set' : ''}`} aria-label={label} title={set ? 'Has its own options' : label} onClick={onClick}>
      ⚙{set && <span className="dot" aria-hidden="true" />}
    </button>
  );
}

interface PanelProps<T> {
  label: string;
  copies: number;
  phase: Phase;
  /** The page's settings, which unset options fall back to. */
  page: Situation;
  v: T;
  /** null clears the unit's options. */
  set: (next: T | null) => void;
  onClose: () => void;
}

/** Set one option; a value equal to its default is removed rather than stored. */
function patchOpts<T extends object>(v: T, key: keyof T, value: T[keyof T], dflt: unknown): T {
  const next = { ...v };
  if (value === dflt) delete next[key];
  else next[key] = value;
  return next;
}

function PanelHead({ title, copies, onReset, onClose, any }: { title: string; copies: number; onReset: () => void; onClose: () => void; any: boolean }) {
  return (
    <div className="unit-opts-head">
      <h3>{title}</h3>
      <span className="spacer" />
      <button className="ghost small" disabled={!any} onClick={onReset}>Reset</button>
      <button className="ghost small" onClick={onClose}>Done</button>
      {copies > 1 && (
        <p className="muted small unit-opts-note">
          These apply to all {copies} identical units. Untick <b>Combine identical units</b> to set them one by one.
        </p>
      )}
    </div>
  );
}

function AttackerPanel({ label, copies, phase, page, v, set, onClose, bonuses, armyTicked }: PanelProps<AttackerOptions> & {
  bonuses: AttackBonus[];
  /** Conditions ticked for the whole army. */
  armyTicked: ReadonlySet<string>;
}) {
  const up = <K extends keyof AttackerOptions>(k: K, value: AttackerOptions[K], dflt: unknown) => set(patchOpts(v, k, value, dflt));
  const ticked = new Set(v.conditions ?? []);
  const toggle = (k: string, on: boolean) => {
    const next = on ? [...new Set([...(v.conditions ?? []), k])] : (v.conditions ?? []).filter((x) => x !== k);
    up('conditions', next.length ? next : undefined, undefined);
  };
  const mod = (k: 'skillMod' | 'hitMod' | 'woundMod' | 'attacksMod' | 'strengthMod' | 'apMod' | 'damageMod') => ({
    v: v[k] ?? 0,
    set: (n: number) => up(k, n, 0),
  });
  return (
    <section className="unit-opts" aria-label={`Options for ${label}`}>
      <PanelHead
        title={`${label} attacking · ${phase === 'fight' ? 'Fight' : 'Shooting'} phase`}
        copies={copies}
        any={Object.keys(v).length > 0}
        onReset={() => set(null)}
        onClose={onClose}
      />
      <div className="combat-checks">
        {phase === 'shooting' ? (
          <>
            <Check label="Within half range" v={v.halfRange ?? page.halfRange} set={(b) => up('halfRange', b, page.halfRange)} />
            <Check label="Remained stationary" v={v.stationary ?? page.stationary} set={(b) => up('stationary', b, page.stationary)} />
          </>
        ) : (
          <Check label="Charged this turn" v={v.charged ?? page.charged} set={(b) => up('charged', b, page.charged)} />
        )}
        <Check label="Lethal Hits" hint="all weapons" v={v.lethalHits ?? false} set={(b) => up('lethalHits', b, false)} />
        <Check label="Devastating Wounds" hint="all weapons" v={v.devastatingWounds ?? false} set={(b) => up('devastatingWounds', b, false)} />
      </div>
      {bonuses.length > 0 && (
        <>
          <p className="muted small unit-opts-sub">From its abilities, wargear, enhancements and detachment (applied automatically; tick conditions that hold for this unit):</p>
          <BonusList bonuses={bonuses} ticked={ticked} toggle={toggle} locked={armyTicked} />
        </>
      )}
      <div className="combat-mods">
        <RerollSelect label="Re-roll hits" v={v.rerollHits ?? 'none'} set={(r) => up('rerollHits', r, 'none')} />
        <RerollSelect label="Re-roll wounds" v={v.rerollWounds ?? 'none'} set={(r) => up('rerollWounds', r, 'none')} />
        <label className="field">
          Critical hits on
          <select value={v.critHitOn ?? 6} onChange={(e) => up('critHitOn', Number(e.target.value), 6)}>
            {[6, 5, 4].map((n) => <option key={n} value={n}>{n}+</option>)}
          </select>
        </label>
        <label className="field">
          Sustained Hits
          <select value={v.sustainedHits ?? 0} onChange={(e) => up('sustainedHits', Number(e.target.value), 0)}>
            <option value={0}>Weapon&apos;s own</option>
            {[1, 2, 3].map((n) => <option key={n} value={n}>{n} (all weapons)</option>)}
          </select>
        </label>
        <Mod label="BS / WS" hint="+1 improves" {...mod('skillMod')} />
        <Mod label="Hit roll" hint="max ±1 in total" {...mod('hitMod')} />
        <Mod label="Wound roll" hint="max ±1 in total" {...mod('woundMod')} />
        <Mod label="Attacks" {...mod('attacksMod')} />
        <Mod label="Strength" {...mod('strengthMod')} />
        <Mod label="AP" hint="−1 improves" {...mod('apMod')} />
        <Mod label="Damage" {...mod('damageMod')} />
      </div>
    </section>
  );
}

const SAVE_CHOICES = [2, 3, 4, 5, 6];

function DefenderPanel({ label, copies, phase, page, v, set, onClose }: PanelProps<DefenderOptions>) {
  const up = <K extends keyof DefenderOptions>(k: K, value: DefenderOptions[K], dflt: unknown) => set(patchOpts(v, k, value, dflt));
  const mod = (k: 'hitMod' | 'woundMod' | 'apMod' | 'damageMod' | 'saveMod') => ({ v: v[k] ?? 0, set: (n: number) => up(k, n, 0) });
  const pick = (k: 'invuln' | 'fnp', text: string) => (
    <label className="field">
      {text}
      <select value={v[k] ?? ''} onChange={(e) => up(k, e.target.value ? Number(e.target.value) : undefined, undefined)}>
        <option value="">Datasheet / wargear</option>
        {SAVE_CHOICES.map((n) => <option key={n} value={n}>{n}+</option>)}
      </select>
    </label>
  );
  return (
    <section className="unit-opts" aria-label={`Options for ${label}`}>
      <PanelHead
        title={`Attacks against ${label} · ${phase === 'fight' ? 'Fight' : 'Shooting'} phase`}
        copies={copies}
        any={Object.keys(v).length > 0}
        onReset={() => set(null)}
        onClose={onClose}
      />
      {phase === 'shooting' && (
        <div className="combat-checks">
          <Check label="In cover" v={v.cover ?? page.cover} set={(b) => up('cover', b, page.cover)} />
        </div>
      )}
      <div className="combat-mods">
        <Mod label="Hit rolls against it" hint="e.g. −1 to be hit" {...mod('hitMod')} />
        <Mod label="Wound rolls against it" {...mod('woundMod')} />
        <Mod label="AP of attacks" hint="+1 worsens" {...mod('apMod')} />
        <Mod label="Damage of attacks" hint="e.g. −1" {...mod('damageMod')} />
        <Mod label="Its save rolls" hint="+1 improves" {...mod('saveMod')} />
        {pick('invuln', 'Invulnerable save')}
        {pick('fnp', 'Feel No Pain')}
      </div>
      <p className="muted small">
        These add to the attacker&apos;s own options. Hit and Wound roll modifiers are capped at ±1 after everything is added
        up; an invulnerable save or Feel No Pain here replaces the unit&apos;s own only when it&apos;s better.
      </p>
    </section>
  );
}
