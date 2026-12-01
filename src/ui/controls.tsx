/** Small form controls shared by the Combat and List vs List pages. */
import type { Reroll } from '../combat/engine.ts';
import type { ArmyList } from '../model/list.ts';
import { bonusEffectText, bonusText, conditionKey, type AttackBonus } from '../combat/bonuses.ts';
import type { ArmyRuleChoices, Imperative } from '../combat/armyRules.ts';

export function Check({ label, hint, v, set }: { label: string; hint?: string; v: boolean; set: (v: boolean) => void }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={v} onChange={(e) => set(e.target.checked)} />
      {label}
      {hint && <span className="muted small">({hint})</span>}
    </label>
  );
}

export function RerollSelect({ label, v, set }: { label: string; v: Reroll; set: (v: Reroll) => void }) {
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

export function Mod({ label, hint, v, set }: { label: string; hint?: string; v: number; set: (v: number) => void }) {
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

/**
 * Attack bonuses from rules text: ones that always apply as plain lines, conditional ones
 * as boxes to tick when their condition holds.
 */
export function BonusList({ bonuses, ticked, toggle, empty, locked }: {
  bonuses: AttackBonus[];
  ticked: ReadonlySet<string>;
  toggle: (key: string, on: boolean) => void;
  empty?: string;
  /** Conditions already ticked elsewhere (for the whole army): shown ticked, not changeable here. */
  locked?: ReadonlySet<string>;
}) {
  const always = bonuses.filter((b) => !b.condition);
  const seen = new Set<string>();
  const conditional = bonuses.filter((b) => b.condition && !seen.has(conditionKey(b)) && seen.add(conditionKey(b)));
  if (!always.length && !conditional.length) return empty ? <p className="muted small">{empty}</p> : null;
  return (
    <ul className="bonus-list small">
      {always.map((b, i) => <li key={`a${i}`}>{bonusText(b)}</li>)}
      {conditional.map((b) => {
        const k = conditionKey(b);
        return (
          <li key={k} className="bonus-cond">
            <label className="toggle">
              <input type="checkbox" checked={ticked.has(k) || !!locked?.has(k)} disabled={!!locked?.has(k)} onChange={(e) => toggle(k, e.target.checked)} />
              <span>
                If {b.condition}: {bonusEffectText(b)} <span className="muted">({b.rule}, {b.source}{locked?.has(k) ? '; ticked for the whole army' : ''})</span>
              </span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}

/** A drop-down of saved lists (name, faction, author). */
/** An army's choice of Doctrina Imperative, and whether its other units are near Battleline ones. */
export function ArmyRulesPicker({ side, v, set }: { side: string; v: ArmyRuleChoices; set: (v: ArmyRuleChoices) => void }) {
  return (
    <div className="army-rules">
      <label className="field">
        {side}'s Doctrina Imperative
        <select value={v.imperative ?? ''} onChange={(e) => set({ ...v, imperative: (e.target.value || null) as Imperative | null })}>
          <option value="">None</option>
          <option value="protector">Protector: +1 BS, [HEAVY]; −1 to be hit in melee*</option>
          <option value="conqueror">Conqueror: +1 WS; +1 AP*</option>
        </select>
      </label>
      <Check
        label='* Non-Battleline units are within 6" of a Battleline unit'
        v={!!v.nearBattleline}
        set={(on) => set({ ...v, nearBattleline: on })}
      />
    </div>
  );
}

export function ListSelect({ label, lists, value, factionName, set, onOpen }: {
  label: string;
  lists: ArmyList[];
  value: string | undefined;
  factionName: (id: string) => string;
  set: (id: string) => void;
  /** Shows a button beside the drop-down that opens the chosen list. */
  onOpen?: (id: string) => void;
}) {
  const select = (
    <select value={value ?? ''} disabled={!lists.length} onChange={(e) => set(e.target.value)}>
      {!lists.length && <option>No lists with units</option>}
      {lists.map((l) => (
        <option key={l.id} value={l.id}>
          {l.name} · {factionName(l.factionId)}{l.author ? ` · ${l.author}` : ''}
        </option>
      ))}
    </select>
  );
  return (
    <label className="field">
      {label}
      {onOpen ? (
        <span className="select-open">
          {select}
          <button
            type="button"
            className="ghost small"
            disabled={!value}
            onClick={() => value && onOpen(value)}
            title={`Open the ${label.toLowerCase()} list`}
            aria-label={`Open the ${label.toLowerCase()} list`}
          >
            Open
          </button>
        </span>
      ) : (
        select
      )}
    </label>
  );
}
