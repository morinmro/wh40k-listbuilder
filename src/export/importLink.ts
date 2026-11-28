/**
 * Import from a list page on listhammer.info. The page carries the list in the official
 * app's text format (one block per line), the player's name and the event in its
 * breadcrumb data. The dev server fetches the page (see vite.config.ts), as the site
 * doesn't let other pages read it directly; only list pages, one per click.
 *
 * No imports, so vite.config.ts can use `listPageUrl` too.
 */

const LIST_URL = /^https?:\/\/(?:www\.)?listhammer\.info\/list\/([A-Za-z0-9]+)\/?(?:[?#].*)?$/i;

/** The canonical address of a list page, or null if this isn't one. */
export function listPageUrl(input: string): string | null {
  const m = LIST_URL.exec(input.trim());
  return m ? `https://listhammer.info/list/${m[1]}` : null;
}

/** Where the app asks the dev server for a page. */
export const LIST_PAGE_ROUTE = '/api/list-page';

function decode(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** The page's visible text, one line per block element. */
export function htmlLines(html: string): string[] {
  const text = html
    .replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(?:br|\/div|\/p|\/li|\/h\d|\/tr|\/section|\/header|\/footer|\/main)\b[^>]*>/gi, '\n')
    // Inline elements side by side ("Runtherd" + "10 Points") keep a space between them.
    .replace(/<\/(?:a|span|b|strong|em)>/gi, ' ')
    .replace(/<[^>]+>/g, '');
  return decode(text).split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

export interface ListPage {
  /** The list in the text format, for `parseListText`. */
  text: string;
  author: string | null;
  event: string | null;
}

/** "Warhammer 40,000 - 2026 World Championships of Warhammer" -> "2026 World Championships of Warhammer" */
export const cleanEvent = (e: string) => e.replace(/^Warhammer 40,?000\s*[-–:]\s*/i, '').trim();

function breadcrumb(html: string): { author: string | null; event: string | null } {
  let author: string | null = null;
  let event: string | null = null;
  for (const m of html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data = JSON.parse(m[1]!) as { '@type'?: string; itemListElement?: { name?: string; item?: string }[] };
      if (data['@type'] !== 'BreadcrumbList') continue;
      for (const it of data.itemListElement ?? []) {
        if (!it.name || !it.item) continue;
        if (/\/events\//.test(it.item)) event = it.name;
        if (/\/list\//.test(it.item)) author = it.name.replace(/\s+-\s+List$/i, '');
      }
    } catch {
      // not JSON: ignore
    }
  }
  if (!author || !event) {
    // "<player> - <faction> List at <event> - Listhammer"
    const t = /<title>([^<]*)<\/title>/i.exec(html);
    const m = t && /^(.+?) - .+? List at (.+?) - Listhammer$/.exec(decode(t[1]!).trim());
    if (m) {
      author ??= m[1]!;
      event ??= m[2]!;
    }
  }
  return { author: author ? decode(author).trim() : null, event: event ? cleanEvent(decode(event)) || null : null };
}

/** The list, author and event on a list page; null when the page has no list. */
export function parseListPage(html: string): ListPage | null {
  const lines = htmlLines(html);
  // The header: a "(n Detachment Points)" line, a line or two below the list's name.
  const det = lines.findIndex((l) => /\(\s*\d+\s*Detachment Points?\s*\)$/i.test(l));
  if (det < 0) return null;
  let start = -1;
  for (let i = det - 1; i >= Math.max(0, det - 4); i--)
    if (/\(\s*[\d,]+\s*Points?\s*\)$/i.test(lines[i]!)) {
      start = i;
      break;
    }
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > det && /^Exported with\b/i.test(l));
  if (end < 0) end = lines.length;
  return { text: lines.slice(start, end + 1).join('\n'), ...breadcrumb(html) };
}
