/**
 * Visual width of a string in a monospace terminal.
 *
 * Handles:
 *   - Hangul / CJK / fullwidth forms                 (width 2)
 *   - Control characters                              (width 0)
 *   - Variation Selector-16 (U+FE0F)                  → promote previous to width 2
 *   - Variation Selector-15 (U+FE0E)                  → keep text presentation
 *   - Zero Width Joiner (U+200D)                      → next char joins current cluster
 *   - Skin tone modifiers (U+1F3FB..U+1F3FF)          → width 0 (already counted in base)
 *   - Regional indicator pairs (U+1F1E6..U+1F1FF)     → pair counts as width 2 total
 *
 * Examples:
 *   visualWidth("안녕")        → 4   (Hangul wide)
 *   visualWidth("👨‍👩‍👧")     → 2   (ZWJ family — single cluster)
 *   visualWidth("🇰🇷")        → 2   (regional indicator pair → flag)
 *   visualWidth("👋🏻")        → 2   (emoji + skin tone modifier)
 *   visualWidth("☎️")         → 2   (☎ + FE0F → emoji presentation)
 *   visualWidth("☎")          → 1   (text presentation)
 *   visualWidth("👨‍💻")        → 2   (man + ZWJ + laptop)
 *
 * Zero-dependency. Not as exhaustive as the `string-width` package, but
 * covers every cluster pattern that appears in CLI prompts.
 */

const ZWJ = 0x200d;
const VS15 = 0xfe0e; // text presentation
const VS16 = 0xfe0f; // emoji presentation

export function visualWidth(s: string): number {
  let w = 0;
  // True after we've just seen a ZWJ — the next non-zero-width codepoint
  // is part of the same grapheme cluster and contributes 0.
  let joined = false;
  // True after a Regional Indicator letter — the next RI letter is the
  // second half of a flag pair and contributes 0.
  let inRiPair = false;
  // True after we counted a "narrow emoji base" that VS16 could promote.
  let canPromote = false;

  for (const ch of s) {
    const code = ch.codePointAt(0);
    if (code === undefined) continue;

    // Variation Selector-16: promote previous narrow base to width 2.
    if (code === VS16) {
      if (canPromote) {
        w += 1; // 1 → 2
        canPromote = false;
      }
      continue;
    }
    // Variation Selector-15: force text presentation (no promotion).
    if (code === VS15) {
      canPromote = false;
      continue;
    }
    // ZWJ: width 0; mark next codepoint as joined.
    if (code === ZWJ) {
      joined = true;
      canPromote = false;
      continue;
    }
    // Skin tone modifiers: width 0 (the base already contributed width).
    if (code >= 0x1f3fb && code <= 0x1f3ff) {
      canPromote = false;
      continue;
    }
    // Regional indicators: paired into a flag of total width 2.
    if (code >= 0x1f1e6 && code <= 0x1f1ff) {
      canPromote = false;
      if (inRiPair) {
        inRiPair = false; // second half — already counted
      } else {
        w += 2;
        inRiPair = true;
      }
      continue;
    }
    inRiPair = false;

    // Control characters: width 0.
    if (isControl(code)) {
      canPromote = false;
      continue;
    }

    // Joined into a ZWJ cluster: contribute 0.
    if (joined) {
      joined = false;
      canPromote = false;
      continue;
    }

    if (isWide(code)) {
      w += 2;
      canPromote = false;
    } else if (isEmojiNarrowBase(code)) {
      // Width 1 by default; VS16 may promote to width 2.
      w += 1;
      canPromote = true;
    } else {
      w += 1;
      canPromote = false;
    }
  }

  return w;
}

function isControl(code: number): boolean {
  // C0 + DEL + C1
  return code < 0x20 || (code >= 0x7f && code < 0xa0);
}

function isWide(code: number): boolean {
  return (
    (code >= 0x1100 && code <= 0x115f) ||  // Hangul Jamo
    (code >= 0x2e80 && code <= 0x303e) ||  // CJK Radicals, Kangxi
    (code >= 0x3041 && code <= 0x33ff) ||  // Hiragana, Katakana, Bopomofo
    (code >= 0x3400 && code <= 0x4dbf) ||  // CJK Ext A
    (code >= 0x4e00 && code <= 0x9fff) ||  // CJK Unified Ideographs
    (code >= 0xa000 && code <= 0xa4cf) ||  // Yi
    (code >= 0xac00 && code <= 0xd7a3) ||  // Hangul Syllables
    (code >= 0xf900 && code <= 0xfaff) ||  // CJK Compat Ideographs
    (code >= 0xfe30 && code <= 0xfe4f) ||  // CJK Compat Forms
    (code >= 0xff00 && code <= 0xff60) ||  // Fullwidth Forms
    (code >= 0xffe0 && code <= 0xffe6) ||  // Fullwidth Signs
    // Emoji ranges that always render wide (no VS16 needed)
    (code >= 0x1f300 && code <= 0x1f64f) ||  // Misc Symbols & Pictographs, Emoticons
    (code >= 0x1f680 && code <= 0x1f6ff) ||  // Transport & Map
    (code >= 0x1f700 && code <= 0x1f77f) ||  // Alchemical
    (code >= 0x1f780 && code <= 0x1f7ff) ||  // Geometric Shapes Ext
    (code >= 0x1f800 && code <= 0x1f8ff) ||  // Supplemental Arrows-C
    (code >= 0x1f900 && code <= 0x1f9ff) ||  // Supplemental Symbols & Pictographs
    (code >= 0x1fa00 && code <= 0x1faff) ||  // Symbols & Pictographs Ext-A
    // Scattered "Emoji_Presentation=Yes by default" outside the main blocks
    code === 0x2b05 || code === 0x2b06 || code === 0x2b07 ||  // ⬅ ⬆ ⬇
    code === 0x2b1b || code === 0x2b1c ||                       // ⬛ ⬜
    code === 0x2b50 || code === 0x2b55 ||                       // ⭐ ⭕
    // CJK Extensions B/C/D/E/F/G
    (code >= 0x20000 && code <= 0x2fffd) ||
    (code >= 0x30000 && code <= 0x3fffd)
  );
}

/**
 * Codepoints that default to text width 1 but become emoji width 2 when
 * followed by VS16 (U+FE0F). Examples: ☎ → ☎️, ❤ → ❤️, ✈ → ✈️, ☀ → ☀️.
 *
 * We cover the common ranges (Misc Symbols, Dingbats) plus a handful of
 * scattered codepoints that frequently appear with VS16.
 */
function isEmojiNarrowBase(code: number): boolean {
  return (
    (code >= 0x2600 && code <= 0x26ff) ||  // Misc Symbols
    (code >= 0x2700 && code <= 0x27bf) ||  // Dingbats
    code === 0x203c ||                      // ‼
    code === 0x2049 ||                      // ⁉
    (code >= 0x2122 && code <= 0x2139) ||  // ™, ℹ
    (code >= 0x2194 && code <= 0x2199) ||  // arrows
    (code >= 0x21a9 && code <= 0x21aa) ||  // arrows
    code === 0x231a ||                      // ⌚
    code === 0x231b ||                      // ⌛
    code === 0x2328 ||                      // ⌨
    (code >= 0x23e9 && code <= 0x23f3) ||  // ⏩
    code === 0x24c2 ||                      // Ⓜ
    (code >= 0x25aa && code <= 0x25ab) ||  // ▪ ▫
    code === 0x25b6 ||                      // ▶
    code === 0x25c0 ||                      // ◀
    (code >= 0x25fb && code <= 0x25fe)     // ◻ ◼
  );
}

/**
 * Strip CSI escape sequences for measurement. Covers:
 *   - SGR colors / styles      `\x1b[1;31m`
 *   - Cursor moves             `\x1b[10;5H`, `\x1b[A`
 *   - Line/screen erase        `\x1b[2K`, `\x1b[J`
 *   - DEC private modes        `\x1b[?25h`, `\x1b[?1006l`
 * The `[?>!]?` prefix is what makes private-mode sequences (which
 * include a `?`) strippable — without it visualWidth() would over-count
 * any message that embedded a mode-switching escape.
 */
export function stripAnsi(s: string): string {
  return s.replace(/\x1b\[[?>!]?[0-9;]*[a-zA-Z]/g, "");
}

/** Width of a styled string (ignores ANSI). */
export function styledWidth(s: string): number {
  return visualWidth(stripAnsi(s));
}
