import type { Datasheet, WeaponProfile } from '../shared/types.ts';
import type { FactionIndex } from '../model/faction.ts';
import { describeComposition } from '../model/composition.ts';
import { Html } from './Html.tsx';
import { groupAbilities, pickText } from '../model/abilityOptions.ts';

function Weapons({ title, weapons }: { title: string; weapons: WeaponProfile[] }) {
  if (!weapons.length) return null;
  const melee = title === 'Melee';
  return (
    <div className="table-wrap">
      <table className="stats weapons">
        <thead>
          <tr><th>{title} weapons</th><th>Range</th><th>A</th><th>{melee ? 'WS' : 'BS'}</th><th>S</th><th>AP</th><th>D</th></tr>
        </thead>
        <tbody>
          {weapons.map((w) => (
            <tr key={`${w.line}-${w.lineInWargear}`}>
              <td>
                {w.name}
                {w.abilitiesHtml && <Html html={w.abilitiesHtml} className="weapon-abilities" />}
              </td>
              <td>{melee ? 'Melee' : `${w.range}"`}</td>
              <td>{w.A}</td>
              <td>{w.BS_WS}{/^\d+$/.test(w.BS_WS) ? '+' : ''}</td>
              <td>{w.S}</td>
              <td>{w.AP}</td>
              <td>{w.D}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function DatasheetView({ ds, f, compact = false }: { ds: Datasheet; f: FactionIndex; compact?: boolean }) {
  const core = ds.abilities.filter((a) => a.type === 'Core');
  const faction = ds.abilities.filter((a) => a.type === 'Faction');
  const other = ds.abilities.filter((a) => a.type !== 'Core' && a.type !== 'Faction');
  const abilityName = (a: (typeof ds.abilities)[number]) => {
    const def = a.abilityId ? f.abilities[a.abilityId] : undefined;
    return [a.name || def?.name, a.parameter].filter(Boolean).join(' ');
  };
  const leads = ds.leads.map((id) => f.datasheets.get(id)?.name).filter(Boolean);

  return (
    <div className={`datasheet ${compact ? 'compact' : ''}`}>
      <section className="ds-section">
      <div className="ds-label">Profile</div>
      <div className="table-wrap">
        <table className="stats">
          <thead>
            <tr><th></th><th>M</th><th>T</th><th>Sv</th><th>W</th><th>Ld</th><th>OC</th><th>InSv</th></tr>
          </thead>
          <tbody>
            {ds.models.map((m) => (
              <tr key={m.line}>
                <td>{m.name}</td><td>{m.M}</td><td>{m.T}</td><td>{m.Sv}</td><td>{m.W}</td><td>{m.Ld}</td><td>{m.OC}</td><td>{/^\d+$/.test(m.invSv) ? `${m.invSv}+` : m.invSv && m.invSv !== '-' ? m.invSv : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </section>

      {ds.weapons.length > 0 && (
        <section className="ds-section">
          <div className="ds-label">Weapons</div>
          <Weapons title="Ranged" weapons={ds.weapons.filter((w) => w.type === 'Ranged')} />
          <Weapons title="Melee" weapons={ds.weapons.filter((w) => w.type === 'Melee')} />
        </section>
      )}

      {(core.length > 0 || faction.length > 0 || other.length > 0) && (
      <section className="ds-section">
      <div className="ds-label">Abilities</div>
      {(core.length > 0 || faction.length > 0) && (
        <p className="small">
          {core.length > 0 && <><b>Core:</b> {core.map(abilityName).join(', ')}. </>}
          {faction.length > 0 && <><b>Faction:</b> {faction.map(abilityName).join(', ')}.</>}
        </p>
      )}

      {!compact && groupAbilities(ds, other).map((it) =>
        it.a ? (
          <div key={it.a.line} className="rule">
            <b>{abilityName(it.a)}</b>
            <Html html={it.a.descriptionHtml} />
          </div>
        ) : (
          <div key="section" className="ability-section">
            <div className="ability-section-head"><b>{it.section.section}</b> <span className="muted small">{pickText(it.section)}</span></div>
            {it.section.options.map((a) => (
              <div key={a.line} className="rule">
                <b>{abilityName(a)}</b>
                <Html html={a.descriptionHtml} />
              </div>
            ))}
          </div>
        ),
      )}
      {compact && other.length > 0 && (
        <p className="small">
          <b>Datasheet:</b>{' '}
          {groupAbilities(ds, other)
            // The ability that refers to a section of the same name is named once, by the section.
            .filter((it, i, all) => !(it.a && all[i + 1]?.section?.section === it.a.name))
            .map((it) => (it.a ? abilityName(it.a) : `${it.section.section} (${pickText(it.section)}: ${it.section.options.map(abilityName).join(', ')})`))
            .join(', ')}
        </p>
      )}
      </section>
      )}

      <section className="ds-section">
      <div className="ds-label">Unit &amp; wargear</div>
      {ds.compositions.length > 0 && (
        <p className="small"><b>Unit composition:</b> {ds.compositions.map(describeComposition).join(' — or — ')}{ds.maxModels ? ` (max ${ds.maxModels} models)` : ''}</p>
      )}
      <Html html={ds.loadoutHtml} className="small" />
      {compact && ds.options.length > 0 && (
        <details>
          <summary className="small">Wargear options</summary>
          {ds.options.map((o) => <Html key={o.line} html={o.html} className="small option" />)}
        </details>
      )}
      {leads.length > 0 && <p className="small"><b>Can lead:</b> {leads.join(', ')}</p>}
      {ds.isSupport && <p className="small"><b>Support Leader:</b> can join a unit that already has a Leader.</p>}
      {ds.mustBeWarlord && <p className="small"><b>Must be your Warlord.</b></p>}
      {ds.transportHtml && !compact && <div className="small"><b>Transport:</b> <Html html={ds.transportHtml} /></div>}
      </section>
    </div>
  );
}
