/**
 * Shared cursor/index helpers for any list-style prompt
 * (select, multiselect, autocomplete) that needs to skip disabled rows.
 *
 * Kept separate from the components themselves to avoid copy-paste drift
 * — clampValid and stepIndex were duplicated across select.ts and
 * multiselect.ts. A bug fix in one used to silently miss the other.
 */

export interface Disableable {
  disabled?: boolean;
}

/**
 * Clamp `i` into the array's valid range and bump past a leading
 * disabled row, scanning forward first, then backward. Returns 0 if
 * nothing is enabled (caller is expected to have already validated
 * that case and thrown an explicit error message).
 */
export function clampValid<T extends Disableable>(opts: T[], i: number): number {
  // Coerce NaN to 0 BEFORE the min/max clamp. Math.min/max with NaN
  // propagates NaN, which then misses both boundary checks and lands
  // on opts[NaN] = undefined → crash on `.disabled`. Easy to trip:
  // callers compute initial via parseInt of a possibly-missing env
  // var or argv slot. ±Infinity already clamps correctly via Math.min/max
  // so leave those alone — only NaN is the trapdoor.
  const safeI = Number.isNaN(i) ? 0 : i;
  const start = Math.max(0, Math.min(opts.length - 1, safeI));
  if (!opts[start]!.disabled) return start;
  for (let j = start; j < opts.length; j++) {
    if (!opts[j]!.disabled) return j;
  }
  for (let j = start; j >= 0; j--) {
    if (!opts[j]!.disabled) return j;
  }
  return 0;
}

/**
 * Search outward from `from` in `dir` direction for the first enabled
 * option. Returns null when no enabled option is reachable in that
 * direction. Used by Home/End keys to land cleanly on a usable row.
 */
export function firstEnabled<T extends Disableable>(
  opts: T[],
  from: number,
  dir: 1 | -1,
): number | null {
  for (let i = from; i >= 0 && i < opts.length; i += dir) {
    if (!opts[i]!.disabled) return i;
  }
  return null;
}

/**
 * Move `from` by `delta` positions, skipping disabled rows. With
 * `loop=true` wrapping goes around either end. Without it, the cursor
 * stops at the first reachable enabled boundary in either direction.
 * Inner `guard` bounds the disabled-skip scan so a list of all-disabled
 * options can't spin forever.
 */
export function stepIndex<T extends Disableable>(
  opts: T[],
  from: number,
  delta: number,
  loop: boolean,
): number {
  if (delta === 0) return from;
  const n = opts.length;
  // Defensive: NaN `from` would propagate through every `next = i + dir`
  // and land us on opts[NaN]. Same shape as the clampValid fix.
  // (±Infinity falls through to the boundary checks correctly, so only
  // NaN needs to be neutralized.)
  let i = Number.isNaN(from) ? 0 : from;
  const dir: 1 | -1 = delta > 0 ? 1 : -1;
  let steps = Math.abs(delta);
  while (steps > 0) {
    let next = i + dir;
    if (next < 0) next = loop ? n - 1 : i;
    if (next >= n) next = loop ? 0 : i;
    let guard = n;
    while (opts[next]!.disabled && guard-- > 0) {
      next += dir;
      if (next < 0) next = loop ? n - 1 : 0;
      if (next >= n) next = loop ? 0 : n - 1;
    }
    if (opts[next]!.disabled) return i;
    i = next;
    steps--;
  }
  return i;
}
