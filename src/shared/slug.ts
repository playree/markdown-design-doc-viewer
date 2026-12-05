/**
 * Prefix for generated heading ids. Keeps them from clashing with `document` properties
 * (`title`, `links`, ...), which DOMPurify would otherwise strip to prevent DOM clobbering.
 */
export const HEADING_ID_PREFIX = 'sn-';

export function slugify(text: string): string {
  const slug = text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s+/g, '-');
  return slug || 'section';
}

/** Allocates a heading id in document order, including collisions with an already suffixed slug. */
export function reserveHeadingId(base: string, used: Set<string>): string {
  let id = base;
  for (let n = 1; used.has(id); n++) {
    id = `${base}-${n}`;
  }
  used.add(id);
  return id;
}

/** The decoded name of a `#fragment` link. */
export function fragmentName(href: string): string {
  const name = href.slice(1);
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

/** The generated heading ID of a fragment may be written without its prefix or before slugification. */
export function headingForFragment<T>(name: string, byId: (id: string) => T): T {
  return byId(HEADING_ID_PREFIX + name) ?? byId(HEADING_ID_PREFIX + slugify(name));
}
