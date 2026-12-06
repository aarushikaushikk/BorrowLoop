/**
 * The `<li>` items in rendered markup, one string each, in order. Splits on
 * real `<li>` tags only: React also emits `<link rel="preload">` for images.
 */
export function listItems(html: string): string[] {
  return html
    .split(/<li[\s>]/)
    .slice(1)
    .map((part) => part.split("</li>")[0] ?? "");
}
