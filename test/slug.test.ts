import { describe, expect, it } from 'vitest';
import { reserveHeadingId } from '../src/shared/slug';

/** The ids as they were allocated by trying every suffix from 1 for each heading. */
function idsFromOne(bases: string[]): string[] {
  const used = new Set<string>();
  return bases.map((base) => {
    let id = base;
    for (let n = 1; used.has(id); n++) {
      id = `${base}-${n}`;
    }
    used.add(id);
    return id;
  });
}

function ids(bases: string[], used = new Map<string, number>()): string[] {
  return bases.map((base) => reserveHeadingId(base, used));
}

describe('reserveHeadingId', () => {
  it('numbers equal headings, skipping the ids taken by headings already suffixed', () => {
    expect(ids(['x', 'x', 'x-1', 'x', 'x-3', 'x', 'x-1'])).toEqual(['x', 'x-1', 'x-1-1', 'x-2', 'x-3', 'x-4', 'x-1-2']);
  });

  it('allocates the same ids as trying every suffix, in any order of the headings', () => {
    const words = ['x', 'x-1', 'x-2', 'x-1-1', 'x-10', 'y', 'y-1'];
    // A fixed sequence (a linear congruential generator), so that a failure can be reproduced.
    let seed = 1;
    const next = (): number => (seed = (seed * 48271) % 2147483647);
    for (let i = 0; i < 300; i++) {
      const bases = Array.from({ length: 40 }, () => words[next() % words.length]);
      expect(ids(bases)).toEqual(idsFromOne(bases));
    }
  });

  it('looks up a number of ids proportional to the headings', () => {
    class CountingMap extends Map<string, number> {
      lookups = 0;
      override get(key: string): number | undefined {
        this.lookups++;
        return super.get(key);
      }
      override has(key: string): boolean {
        this.lookups++;
        return super.has(key);
      }
    }
    const count = 5000;
    const equal = new CountingMap();
    ids(Array.from({ length: count }, () => 'x'), equal);
    expect(equal.lookups).toBeLessThanOrEqual(count * 3);
    // The suffixes taken by other headings are skipped once.
    const suffixed = new CountingMap();
    ids([...Array.from({ length: count }, (_, i) => `x-${i + 1}`), ...Array.from({ length: count }, () => 'x')], suffixed);
    expect(suffixed.lookups).toBeLessThanOrEqual(count * 2 * 3);
  });
});
