/**
 * Parses ANSI mouse events emitted by terminals in SGR mode (1006).
 *
 * SGR format: ESC [ < button ; x ; y M|m
 *   - "M" = press / motion
 *   - "m" = release
 *
 * Button code bits (decoded):
 *   bits 0-1 : button id (0=left, 1=middle, 2=right, 3=none/release)
 *   bit 2    : shift modifier
 *   bit 3    : alt/meta modifier
 *   bit 4    : ctrl modifier
 *   bit 5    : motion (drag)
 *   bit 6    : wheel event (64=up, 65=down, 66=left, 67=right)
 */

export type MouseButton =
  | "left"
  | "middle"
  | "right"
  | "wheel-up"
  | "wheel-down"
  | "wheel-left"
  | "wheel-right"
  | "none";

export interface MouseEvent {
  button: MouseButton;
  x: number; // 1-based column
  y: number; // 1-based row (absolute terminal row)
  pressed: boolean;
  drag: boolean;
  shift: boolean;
  alt: boolean;
  ctrl: boolean;
  raw: string;
}

// Allow buffered double-event payloads ("...M\x1b[<...m").
const SGR_GLOBAL = /\x1b\[<(\d+);(\d+);(\d+)([Mm])/g;

/**
 * Parse the first mouse event found in `data`.
 * Returns null if no SGR mouse sequence is present or if the coordinates
 * are out of range (SGR is 1-based; x/y < 1 indicates a malformed event
 * that would corrupt downstream hit-test math).
 */
export function parseMouse(data: Buffer | string): MouseEvent | null {
  const s = typeof data === "string" ? data : data.toString("utf8");
  SGR_GLOBAL.lastIndex = 0;
  // Scan forward past any malformed (x<1 or y<1) frames so a corrupt
  // event doesn't poison the whole chunk — terminals occasionally emit
  // garbage during paste/resize and we'd rather silently skip it than
  // hand callers a click on column 0.
  let m: RegExpExecArray | null;
  while ((m = SGR_GLOBAL.exec(s)) !== null) {
    const ev = decode(m);
    if (ev) return ev;
  }
  return null;
}

/**
 * Parse all mouse events in `data`. Useful when a stdin chunk batches
 * multiple events (common for fast wheel scroll). Malformed events
 * (x/y < 1) are dropped, not returned.
 */
export function parseMouseAll(data: Buffer | string): MouseEvent[] {
  const s = typeof data === "string" ? data : data.toString("utf8");
  const out: MouseEvent[] = [];
  SGR_GLOBAL.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = SGR_GLOBAL.exec(s)) !== null) {
    const ev = decode(m);
    if (ev) out.push(ev);
  }
  return out;
}

function decode(m: RegExpExecArray): MouseEvent | null {
  const code = parseInt(m[1]!, 10);
  const x = parseInt(m[2]!, 10);
  const y = parseInt(m[3]!, 10);
  // Defensive: SGR mouse coords are 1-based. A 0 (or negative — shouldn't
  // happen but parseInt could produce NaN on weird input) means the
  // sequence is malformed; returning it would land hit-tests on a phantom
  // row/column and silently misroute clicks.
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 1 || y < 1) {
    return null;
  }
  const pressed = m[4] === "M";

  const shift = (code & 4) !== 0;
  const alt = (code & 8) !== 0;
  const ctrl = (code & 16) !== 0;
  const drag = (code & 32) !== 0;
  const wheel = (code & 64) !== 0;

  let button: MouseButton;
  if (wheel) {
    const wheelCode = code & 3;
    if (wheelCode === 0) button = "wheel-up";
    else if (wheelCode === 1) button = "wheel-down";
    else if (wheelCode === 2) button = "wheel-left";
    else button = "wheel-right";
  } else {
    const btn = code & 3;
    if (btn === 0) button = "left";
    else if (btn === 1) button = "middle";
    else if (btn === 2) button = "right";
    else button = "none"; // release in non-SGR; in SGR this is rare
  }

  return {
    button,
    x,
    y,
    pressed,
    drag,
    shift,
    alt,
    ctrl,
    raw: m[0]!,
  };
}

/**
 * Strip mouse escape sequences from a stdin chunk, leaving the rest
 * (e.g. keypresses) intact. Useful when one chunk mixes a wheel event
 * with a typed character.
 */
export function stripMouse(data: Buffer | string): string {
  const s = typeof data === "string" ? data : data.toString("utf8");
  return s.replace(SGR_GLOBAL, "");
}

/**
 * Stateful mouse parser. Buffers partial SGR sequences across stdin
 * chunks — important for SSH or slow links where a sequence like
 * `\x1b[<0;10;5M` may split across two `data` events.
 *
 * Each prompt instance should use its own MouseBuffer. After parsing,
 * non-mouse bytes can be retrieved via `consumeRemaining()` for key
 * handling.
 */
export class MouseBuffer {
  private buf = "";

  /**
   * Feed a raw stdin chunk. Returns all complete mouse events found
   * within it. Any non-mouse bytes (key escape sequences, typed chars)
   * AND any trailing partial mouse sequence are retained in the buffer
   * for `consumeRemaining()` / next `feed()`.
   */
  feed(data: Buffer | string): MouseEvent[] {
    this.buf += typeof data === "string" ? data : data.toString("utf8");
    const events: MouseEvent[] = [];
    const re = new RegExp(SGR_GLOBAL.source, "g");
    let m: RegExpExecArray | null;
    // Collect non-mouse spans so we can rebuild the buffer with mouse
    // events removed but everything else preserved.
    const parts: string[] = [];
    let lastEnd = 0;
    while ((m = re.exec(this.buf)) !== null) {
      // Keep whatever was BEFORE this match (key bytes, garbage, etc.)
      if (m.index > lastEnd) parts.push(this.buf.slice(lastEnd, m.index));
      const ev = decode(m);
      // Drop malformed events (x/y < 1) so a corrupt frame can't reach
      // a consumer and trigger a bogus hit-test.
      if (ev) events.push(ev);
      lastEnd = re.lastIndex;
    }
    // Keep the tail too — may contain a partial mouse sequence that will
    // complete on the next chunk, or plain key bytes.
    parts.push(this.buf.slice(lastEnd));
    this.buf = parts.join("");

    // Safety: cap buffer to prevent unbounded growth on garbage input.
    // 8KB tolerates a respectable paste while still defending against an
    // infinite-loop pathology. When we have to drop, prefer keeping a tail
    // window so a partial mouse sequence (or a real key) isn't nuked just
    // because there's no `\x1b` anchor anywhere in the buffer.
    const CAP = 8192;
    const TAIL = 1024;
    if (this.buf.length > CAP) {
      const lastEsc = this.buf.lastIndexOf("\x1b");
      if (lastEsc >= 0 && lastEsc > this.buf.length - TAIL) {
        // Keep from the last ESC onward — preserves a partial mouse seq.
        this.buf = this.buf.slice(lastEsc);
      } else {
        // No recent ESC — preserve last TAIL bytes so we don't lose
        // a stream of typed characters that happen to overflow the cap.
        this.buf = this.buf.slice(-TAIL);
      }
    }

    return events;
  }

  /**
   * Return non-mouse data accumulated since the last call. Drains the
   * buffer of anything that can't be a partial SGR mouse sequence —
   * i.e. anything before the last unmatched `\x1b[<` start, plus any
   * bytes that obviously aren't a mouse sequence at all.
   *
   * Call this after `feed()` to get the leftover bytes for key parsing.
   */
  consumeRemaining(): string {
    if (this.buf.length === 0) return "";

    // Look for a potential partial mouse sequence start: "\x1b[<"
    // If present, retain it (and everything after) for the next feed.
    const partial = this.buf.indexOf("\x1b[<");
    if (partial === -1) {
      // No partial mouse seq — all of it is non-mouse data.
      const out = this.buf;
      this.buf = "";
      return out;
    }

    // Validate that what follows "\x1b[<" still looks like an in-progress
    // SGR sequence — i.e., only digits and semicolons (the terminator
    // M/m would have been consumed by feed()). If we see any other byte,
    // this "\x1b[<" is just typed bytes (Alt+[ then literal `<`, common
    // when someone explores key combos) and the trailing characters are
    // real input that needs to reach the key parser. Without this guard
    // those characters get stuck in the buffer forever and the user
    // wonders why their typing was eaten.
    const after = this.buf.slice(partial + 3);
    if (!/^[\d;]*$/.test(after)) {
      const out = this.buf;
      this.buf = "";
      return out;
    }

    const out = this.buf.slice(0, partial);
    this.buf = this.buf.slice(partial);
    return out;
  }

  /** Discard any buffered partial sequence. */
  reset(): void {
    this.buf = "";
  }
}
