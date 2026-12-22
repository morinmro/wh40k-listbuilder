/**
 * Minimal allow-list sanitiser for imported rules text.
 * Keeps formatting tags and their `class` attribute, turns links into spans,
 * and drops images, scripts, styles and anything unrecognised (keeping its text).
 */

const KEEP = new Set([
  'b', 'strong', 'i', 'em', 'u', 'br', 'p', 'div', 'span', 'ul', 'ol', 'li',
  'table', 'thead', 'tbody', 'tr', 'td', 'th', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'sup', 'sub',
]);
const VOID = new Set(['br']);
const DROP_WITH_CONTENT = /<(script|style|iframe|object)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;

export function sanitizeHtml(input: string): string {
  if (!input) return '';
  let s = input.replace(DROP_WITH_CONTENT, '').replace(/<!--[\s\S]*?-->/g, '');
  // The last alternative escapes any '<' that doesn't start a tag, so that removing a tag can't
  // leave a new one behind (`<<x>img ...>`).
  s = s.replace(/<\s*(\/?)\s*([a-zA-Z][a-zA-Z0-9]*)([^>]*)>|</g, (_m, close: string, rawTag: string | undefined, attrs: string) => {
    if (!rawTag) return '&lt;';
    let tag = rawTag.toLowerCase();
    if (tag === 'a') tag = 'span';
    if (!KEEP.has(tag)) return '';
    if (close) return VOID.has(tag) ? '' : `</${tag}>`;
    const cls = /\bclass\s*=\s*"([^"]*)"/i.exec(attrs)?.[1]?.trim();
    const classAttr = cls ? ` class="${cls.replace(/[^\w\s-]/g, '')}"` : '';
    return VOID.has(tag) ? `<${tag}>` : `<${tag}${classAttr}>`;
  });
  return s.trim();
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘',
  rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…',
};

/** Plain text: strip tags, decode common entities, collapse whitespace. */
export function toPlainText(input: string): string {
  if (!input) return '';
  return input
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(li|p|div)>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** Datasheet link hrefs inside rules text: `/<edition>/factions/<faction>/<Slug>`. */
export function extractDatasheetSlugs(html: string): string[] {
  const slugs: string[] = [];
  for (const m of html.matchAll(/href="\/[^/"]+\/factions\/[^/"]+\/([^"#?]+)"/g)) {
    if (m[1]) slugs.push(m[1]);
  }
  return slugs;
}
