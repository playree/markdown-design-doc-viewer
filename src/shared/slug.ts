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

/**
 * Allocates a heading id in document order, including collisions with an already suffixed slug. `used` has the ids
 * allocated so far, each with the next suffix to try when it is the base of another heading: those before it are taken
 * (ids are only added), and trying them again for each heading would take quadratic time with many equal headings.
 */
export function reserveHeadingId(base: string, used: Map<string, number>): string {
  let id = base;
  let n = used.get(base);
  if (n !== undefined) {
    do {
      id = `${base}-${n++}`;
    } while (used.has(id));
    used.set(base, n);
  }
  used.set(id, 1);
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
