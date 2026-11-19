import type { Issue } from '../model/validate.ts';

export function IssuesPanel({ issues, onSelect }: { issues: Issue[]; onSelect: (uid: string) => void }) {
  return (
    <section className="card">
      <h2>Checks</h2>
      {issues.length === 0 ? (
        <p className="good">No problems found.</p>
      ) : (
        <ul className="issues">
          {issues.map((i, n) => (
            <li key={n} className={i.severity}>
              {i.unitUid ? (
                <button className="link" onClick={() => onSelect(i.unitUid!)}>{i.message}</button>
              ) : (
                i.message
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
