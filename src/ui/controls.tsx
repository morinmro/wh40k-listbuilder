/** Small form controls shared by the Combat and List vs List pages. */
import type { Reroll } from '../combat/engine.ts';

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
