/**
 * Renders rules text. The importer has already reduced it to an allow-list of
 * formatting tags (scripts, links, images and attributes other than class removed).
 */
export function Html({ html, className }: { html: string; className?: string }) {
  if (!html) return null;
  return <div className={`rules-text ${className ?? ''}`} dangerouslySetInnerHTML={{ __html: html }} />;
}
