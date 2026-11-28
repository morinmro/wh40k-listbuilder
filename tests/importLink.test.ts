import { describe, expect, it } from 'vitest';
import { cleanEvent, htmlLines, listPageUrl, parseListPage } from '../src/export/importLink.ts';
import { parseListText } from '../src/export/importText.ts';

// A made-up page in the same shape as a list page: no real list, player or event.

const div = (s: string) => `<div class="x"><!--[-->${s}<!--]--></div>`;
const unit = (name: string, pts: number) => `<div><a href="/api/unitSearch?q=${name}" aria-label="Shop for ${name}">${name}</a><span>${pts} Points</span></div>`;
const PAGE = `<!DOCTYPE html><html><head>
<title>Sam Example - Test Legion List at Warhammer 40,000 - Spring Open 2031 - Listhammer</title>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":[
{"@type":"ListItem","position":1,"name":"Listhammer","item":"https://listhammer.info/"},
{"@type":"ListItem","position":2,"name":"Warhammer 40,000 - Spring Open 2031","item":"https://listhammer.info/events/abc123"},
{"@type":"ListItem","position":3,"name":"Sam Example - List","item":"https://listhammer.info/list/def456"}]}</script>
<style>.x{color:red}</style></head><body>
<nav>${div('Factions')}${div('Test Legion')}</nav>
${div('0 – 0 Iron and Fire Hold Fast')}
${div('Copy list')}
${div('Muster &amp; March (1,000 Points)')}
${div('Test Legion')}
${div('Iron and Fire (1 Detachment Point)')}
${div('Hold Fast')}
${div('Incursion (1,000 Points)')}
${div('OTHER DATASHEETS')}
${unit('Walker', 120)}
${div('• 1x Doom Blaster')}
${div('• 1x Stomp')}
${unit('Line Squad', 95)}
${div('• 9x Trooper')}
${div('◦ 9x Knife')}
${div('Exported with App Version: v9.9.9')}
${div('Unit names link to retailers.')}
<script>window.__x = "• 1x Not a unit"</script>
</body></html>`;

describe('list page links', () => {
  it('accepts list page addresses only, in a standard form', () => {
    expect(listPageUrl(' https://listhammer.info/list/def456 ')).toBe('https://listhammer.info/list/def456');
    expect(listPageUrl('https://www.listhammer.info/list/def456/?tab=1#top')).toBe('https://listhammer.info/list/def456');
    expect(listPageUrl('http://listhammer.info/list/def456')).toBe('https://listhammer.info/list/def456');
    for (const bad of ['https://listhammer.info/events/abc', 'https://example.com/list/def456', 'https://listhammer.info.evil.com/list/x', 'https://listhammer.info/list/../x', 'listhammer'])
      expect(listPageUrl(bad)).toBeNull();
  });

  it('turns blocks into lines, with side-by-side elements spaced', () => {
    const lines = htmlLines(PAGE);
    expect(lines).toContain('Walker 120 Points');
    expect(lines).toContain('Muster & March (1,000 Points)');
    expect(lines.some((l) => l.includes('Not a unit') || l.includes('color:red'))).toBe(false);
  });

  it('finds the list, the player and the event', () => {
    const p = parseListPage(PAGE)!;
    expect(p.author).toBe('Sam Example');
    expect(p.event).toBe('Spring Open 2031');
    expect(p.text.split('\n')[0]).toBe('Muster & March (1,000 Points)');
    expect(p.text.split('\n').at(-1)).toMatch(/^Exported with/);
    const parsed = parseListText(p.text);
    expect(parsed.header).toEqual(['Test Legion', 'Iron and Fire (1 Detachment Point)', 'Hold Fast', 'Incursion (1,000 Points)']);
    expect(parsed.units.map((u) => [u.name, u.points])).toEqual([['Walker', 120], ['Line Squad', 95]]);
  });

  it('falls back to the page title, and reports pages without a list', () => {
    const noCrumbs = PAGE.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, '');
    expect([parseListPage(noCrumbs)!.author, parseListPage(noCrumbs)!.event]).toEqual(['Sam Example', 'Spring Open 2031']);
    expect(parseListPage('<html><body><div>Nothing here</div></body></html>')).toBeNull();
    expect(cleanEvent('Warhammer 40,000 – Club Night')).toBe('Club Night');
  });
});
