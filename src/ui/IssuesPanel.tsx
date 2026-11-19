import type { Issue } from '../model/validate.ts';
import { useThemeSettings } from '../theme.ts';
import { framed, voiceFor } from '../mottos.ts';
import { usePopover } from './usePopover.ts';

/**
 * The Legal / N problems counter in the header. Clicking it opens a small window
 * listing the issues; clicking an issue about a unit selects that unit.
 * Closes on Esc, on clicking outside, or on choosing an issue.
 */
export function IssuesButton({ issues, onSelect }: { issues: Issue[]; onSelect: (uid: string) => void }) {
  const { open, setOpen, ref } = usePopover<HTMLDivElement>();
  const { resolved, mottos } = useThemeSettings();
  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.length - errors;
  const voice = voiceFor(resolved);

  const label = errors
    ? `${errors} problem${errors === 1 ? '' : 's'}`
    : `Legal${warnings ? ` · ${warnings} note${warnings === 1 ? '' : 's'}` : ''}`;
  const heading = !mottos ? 'Checks' : framed(errors ? `${voice.problems}: ${errors}` : voice.legal);

  return (
    <div className="issues-wrap" ref={ref}>
      <button
        className={`issues-toggle ${errors ? 'bad' : 'good'}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(!open)}
        title="Show list checks"
      >
        {label} <span className="caret">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div className="issues-pop" role="dialog" aria-label="List checks">
          <div className="issues-pop-head">
            <b className={`${mottos ? 'motto-head' : ''} ${errors ? 'bad' : 'good'}`}>{heading}</b>
            <button className="ghost small" onClick={() => setOpen(false)} aria-label="Close">✕</button>
          </div>
          {issues.length === 0 ? (
            <p className="good">No problems found.</p>
          ) : (
            <ul className="issues">
              {issues.map((i, n) => (
                <li key={n} className={i.severity}>
                  {i.unitUid ? (
                    <button
                      className="link"
                      onClick={() => {
                        onSelect(i.unitUid!);
                        setOpen(false);
                      }}
                    >
                      {i.message}
                    </button>
                  ) : (
                    i.message
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
