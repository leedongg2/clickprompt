import { test } from "node:test";
import assert from "node:assert/strict";
import { MouseBuffer } from "../dist/esm/mouse.js";

test("MouseBuffer: single chunk with complete event", () => {
  const buf = new MouseBuffer();
  const events = buf.feed("\x1b[<0;5;5M");
  assert.equal(events.length, 1);
  assert.equal(events[0].button, "left");
  assert.equal(events[0].x, 5);
  assert.equal(buf.consumeRemaining(), "");
});

test("MouseBuffer: event split across two chunks", () => {
  const buf = new MouseBuffer();
  const first = buf.feed("\x1b[<0;5");
  assert.equal(first.length, 0, "no complete event yet");
  const second = buf.feed(";10M");
  assert.equal(second.length, 1, "completes on second chunk");
  assert.equal(second[0].button, "left");
  assert.equal(second[0].x, 5);
  assert.equal(second[0].y, 10);
});

test("MouseBuffer: event split at every byte", () => {
  const buf = new MouseBuffer();
  const seq = "\x1b[<64;3;4M";
  let totalEvents = 0;
  for (const ch of seq) {
    totalEvents += buf.feed(ch).length;
  }
  assert.equal(totalEvents, 1);
});

test("MouseBuffer: mixed mouse + key bytes", () => {
  const buf = new MouseBuffer();
  // mouse press, then a typed 'q'
  const events = buf.feed("\x1b[<0;5;5Mq");
  assert.equal(events.length, 1);
  const remaining = buf.consumeRemaining();
  assert.equal(remaining, "q");
});

test("MouseBuffer: pure keypress is left in remaining", () => {
  const buf = new MouseBuffer();
  const events = buf.feed("\x1b[A"); // up arrow
  assert.equal(events.length, 0);
  assert.equal(buf.consumeRemaining(), "\x1b[A");
});

test("MouseBuffer: partial mouse seq retained, non-mouse prefix flushed", () => {
  const buf = new MouseBuffer();
  const events = buf.feed("hello\x1b[<0");
  assert.equal(events.length, 0);
  assert.equal(buf.consumeRemaining(), "hello");
  // Now finish the partial
  const more = buf.feed(";5;5M");
  assert.equal(more.length, 1);
});

test("MouseBuffer: multiple events in one chunk", () => {
  const buf = new MouseBuffer();
  const events = buf.feed("\x1b[<64;1;1M\x1b[<64;1;1M\x1b[<65;1;1M");
  assert.equal(events.length, 3);
  assert.equal(events[0].button, "wheel-up");
  assert.equal(events[2].button, "wheel-down");
});

test("MouseBuffer: drag sequence reconstructed across chunks", () => {
  const buf = new MouseBuffer();
  // press
  let events = buf.feed("\x1b[<0;5;5M");
  assert.equal(events.length, 1);
  // drag split
  events = buf.feed("\x1b[<32;5");
  assert.equal(events.length, 0);
  events = buf.feed(";6M\x1b[<32;5;7M");
  assert.equal(events.length, 2);
  assert.equal(events[0].drag, true);
  assert.equal(events[1].drag, true);
  // release
  events = buf.feed("\x1b[<0;5;7m");
  assert.equal(events.length, 1);
  assert.equal(events[0].pressed, false);
});

test("MouseBuffer: garbage input doesn't crash, bounded growth", () => {
  const buf = new MouseBuffer();
  const garbage = "x".repeat(5000);
  const events = buf.feed(garbage);
  assert.equal(events.length, 0);
  const remaining = buf.consumeRemaining();
  // Buffer must not have grown unbounded
  assert.ok(remaining.length <= 5000);
});

test("MouseBuffer: reset clears state", () => {
  const buf = new MouseBuffer();
  buf.feed("\x1b[<0;5");
  buf.reset();
  // After reset, feeding the completion shouldn't produce an event.
  const events = buf.feed(";5M");
  assert.equal(events.length, 0);
});

// ============== BUG #11 regression ==============
// Previously feed() discarded any non-mouse bytes between/before mouse
// events. Result: a chunk like "↑arrow + wheel" lost the arrow.

test("MouseBuffer preserves non-mouse bytes between events (BUG #11)", () => {
  const buf = new MouseBuffer();
  // Arrow up, then wheel down, then 'q'
  const events = buf.feed("\x1b[A\x1b[<65;1;1M\x1b[Bq");
  assert.equal(events.length, 1);
  assert.equal(events[0].button, "wheel-down");
  // The arrows and 'q' must survive
  const remaining = buf.consumeRemaining();
  assert.equal(remaining, "\x1b[A\x1b[Bq");
});

test("MouseBuffer preserves bytes BEFORE the first mouse event", () => {
  const buf = new MouseBuffer();
  const events = buf.feed("\x1b[A\x1b[<0;5;5M");
  assert.equal(events.length, 1);
  assert.equal(buf.consumeRemaining(), "\x1b[A");
});

test("MouseBuffer preserves multiple non-mouse bytes interleaved with mouse", () => {
  const buf = new MouseBuffer();
  // q + click + w + wheel + e
  const events = buf.feed("q\x1b[<0;1;1Mw\x1b[<64;1;1Me");
  assert.equal(events.length, 2);
  assert.equal(events[0].button, "left");
  assert.equal(events[1].button, "wheel-up");
  assert.equal(buf.consumeRemaining(), "qwe");
});

test("MouseBuffer: pure key bytes (no mouse) pass through untouched", () => {
  const buf = new MouseBuffer();
  buf.feed("\x1b[A");
  assert.equal(buf.consumeRemaining(), "\x1b[A");
});

// Regression: a buffer that starts with "\x1b[<" but is followed by
// non-SGR bytes (digits-and-semicolons only is the valid alphabet)
// must be flushed as key input, not held forever waiting for a
// terminator that will never come.
test("MouseBuffer: fake SGR prefix followed by typed chars flushes cleanly", () => {
  const buf = new MouseBuffer();
  // Imagine the user types Alt+[ (ESC [), then `<`, then `abc`.
  buf.feed("\x1b[<abc");
  // No real mouse event — and `abc` (and the orphan prefix) must come
  // out so the key parser can deal with it instead of being eaten.
  assert.equal(buf.consumeRemaining(), "\x1b[<abc");
});

test("MouseBuffer: genuine partial mouse seq is still retained", () => {
  const buf = new MouseBuffer();
  buf.feed("\x1b[<0;5;5"); // missing terminator
  // Bytes after "\x1b[<" are valid SGR alphabet, so this is held for
  // the next feed and consumeRemaining returns nothing.
  assert.equal(buf.consumeRemaining(), "");
  const events = buf.feed("M");
  assert.equal(events.length, 1);
  assert.equal(events[0].button, "left");
});
