/**
 * reorder() — drag-and-drop list reordering for the terminal.
 *
 * This is *the* prompt no other CLI library can offer: real mouse drag
 * with live, in-place item shuffling as the cursor moves. The technique
 * uses the SGR mouse protocol's motion bit (32), enabled via mode `?1002`
 * (button-event tracking).
 *
 *   Press   → grab the item under the cursor
 *   Drag    → continuously move the grabbed item to the row under the cursor;
 *             other items slide out of the way
 *   Release → drop in place
 *
 * Items with `locked: true` are pinned: they can't be grabbed and they
 * stop a drag from crossing them. Use this for "first commit must stay
 * first" in rebase-style flows, or invariant first/last steps.
 *
 * Keyboard fallback (for SSH, scripts, accessibility):
 *   ↑/↓        move highlight
 *   Space      pick up / drop the highlighted item ("grab mode")
 *   ↑/↓ in grab mode = move the grabbed item
 *   PgUp/PgDn  jump by a page
 *   Home/End   jump to first / last
 *   r          reset to the original order
 *   Enter      confirm
 *   Esc / ^C   cancel
 */

import { parseKey } from "../keys.js";
import { MouseBuffer } from "../mouse.js";
import { color, symbols, type ColorName } from "../style.js";
import {
  setupPrompt,
  CancelledError,
  type PromptRuntimeOpts,
} from "../internal/runtime.js";
import { lazy } from "../internal/lazy-prompt.js";
import { visualWidth } from "../internal/string-width.js";

/**
 * A tag-able action that can be applied to a row in reorder().
 * Designed for git-rebase-style flows (pick / squash / drop / fixup
 * / edit / reword) but works for any "list with per-row state" UI.
 *
 * When `actions` is set on the config, reorder() resolves to
 * `Array<{ value, action }>` instead of `T[]`.
 */
export interface ReorderAction {
  /** Hotkey to assign this action to the highlighted row. */
  key: string;
  /** Action name returned in the result. */
  name: string;
  /** Display label for the chip. Defaults to `name`. */
  label?: string;
  /** Chip color. */
  color?: ColorName;
  /** Strike through the row's label (e.g., for "drop"). */
  strike?: boolean;
}

export interface ReorderOption<T = unknown> {
  label: string;
  value: T;
  hint?: string;
  /** Pinned item — cannot be grabbed and blocks crossing during drag. */
  locked?: boolean;
  /** Initial action name (must match an entry in `actions`). */
  action?: string;
}

export interface ReorderConfig<T = unknown> extends PromptRuntimeOpts {
  message: string;
  /** Items to order. (`items` is also accepted as an alias.) */
  options?: ReorderOption<T>[];
  /** Alias for `options`. */
  items?: ReorderOption<T>[];
  /** Visible rows at once. Default 10. */
  pageSize?: number;
  /** Hide the inline hint line. Default false. */
  hideHint?: boolean;
  /**
   * Per-row actions toggled by hotkey. When set, each row renders a
   * `[name]` chip and the result is `{ value, action }[]` instead of
   * `T[]`. The first action is the default for any row that doesn't
   * specify `action` explicitly.
   */
  actions?: ReorderAction[];
}

/** Result row when reorder() is used with `actions`. */
export interface ReorderActionResult<T> {
  value: T;
  action: string;
}

/**
 * Pure helper for moving an item within an array by index, respecting
 * `locked` slots. Exported so consumers can build their own widgets
 * around the same semantics.
 */
export function reorderArray<T>(
  arr: T[],
  from: number,
  to: number,
  isLocked: (item: T) => boolean = () => false,
): T[] {
  const { result } = reorderArrayWithIndex(arr, from, to, isLocked);
  return result;
}

/**
 * Internal: same as `reorderArray` but also returns the new index of the
 * moved item. Avoids relying on `Array.indexOf` (which is unsafe when
 * duplicates exist in the array).
 */
export function reorderArrayWithIndex<T>(
  arr: T[],
  from: number,
  to: number,
  isLocked: (item: T) => boolean = () => false,
): { result: T[]; newIndex: number } {
  if (from === to) return { result: arr.slice(), newIndex: from };
  if (from < 0 || from >= arr.length || to < 0 || to >= arr.length) {
    return { result: arr.slice(), newIndex: from };
  }
  if (isLocked(arr[from]!)) return { result: arr.slice(), newIndex: from };

  // Clamp target if a locked item sits between from and to.
  let clampedTo = to;
  if (from < to) {
    for (let i = from + 1; i <= to; i++) {
      if (isLocked(arr[i]!)) {
        clampedTo = i - 1;
        break;
      }
    }
  } else {
    for (let i = from - 1; i >= to; i--) {
      if (isLocked(arr[i]!)) {
        clampedTo = i + 1;
        break;
      }
    }
  }
  if (clampedTo === from) {
    return { result: arr.slice(), newIndex: from };
  }

  const out = arr.slice();
  const [picked] = out.splice(from, 1);
  out.splice(clampedTo, 0, picked!);
  return { result: out, newIndex: clampedTo };
}

// Overloads: when `actions` is present, the result is the richer
// `{ value, action }[]` shape; otherwise it's the existing T[].
export function reorder<T = unknown>(
  config: ReorderConfig<T> & { actions: ReorderAction[] },
): Promise<ReorderActionResult<T>[]>;
export function reorder<T = unknown>(
  config: ReorderConfig<T>,
): Promise<T[]>;
export function reorder<T = unknown>(
  config: ReorderConfig<T>,
): Promise<T[] | ReorderActionResult<T>[]> {
  return lazy(() => reorderImpl(config));
}

async function reorderImpl<T = unknown>(
  config: ReorderConfig<T>,
): Promise<T[] | ReorderActionResult<T>[]> {
  const {
    message,
    options,
    items: itemsAlias,
    pageSize = 10,
    hideHint = false,
    actions,
  } = config;
  const source = options ?? itemsAlias;
  if (!source || source.length === 0) {
    throw new Error("reorder(): options[] (or items[]) must not be empty");
  }

  // Validate actions config up front so misconfigurations surface
  // before we touch the terminal.
  const actionMode = Array.isArray(actions) && actions.length > 0;
  const actionByKey = new Map<string, ReorderAction>();
  const actionByName = new Map<string, ReorderAction>();
  if (actionMode) {
    for (const a of actions!) {
      if (!a.key || a.key.length !== 1) {
        throw new Error(
          `reorder(): action.key must be a single character, got ${JSON.stringify(a.key)}`,
        );
      }
      const k = a.key.toLowerCase();
      if (actionByKey.has(k)) {
        throw new Error(`reorder(): duplicate action key "${a.key}"`);
      }
      if (actionByName.has(a.name)) {
        throw new Error(`reorder(): duplicate action name "${a.name}"`);
      }
      actionByKey.set(k, a);
      actionByName.set(a.name, a);
    }
  }
  /** Default action name applied to any row that didn't specify one. */
  const defaultAction = actionMode ? actions![0]!.name : null;

  if (actionMode) {
    for (const it of source) {
      if (it.action && !actionByName.has(it.action)) {
        throw new Error(
          `reorder(): item action ${JSON.stringify(it.action)} is not declared in actions[]`,
        );
      }
    }
  }

  const original = source.slice();
  let items: ReorderOption<T>[] = source.slice();

  /** Initial highlight: first non-locked item (or 0 if all locked). */
  const firstFree = items.findIndex((it) => !it.locked);
  let highlighted = firstFree === -1 ? 0 : firstFree;
  /** Keyboard-grab state: items get spliced live as the user moves with arrows. */
  let grabbed: number | null = null;
  /**
   * Mouse-drag state: items DON'T move while dragging — we just show a drop
   * indicator under the cursor and commit the splice on release. This stops
   * the whole list from shuffling on every mouse motion event (a single
   * 10-row drag could trigger 10 splices, each one re-rendering all rows,
   * which read as flicker / "shaky" to users).
   */
  let dragFrom: number | null = null;
  let dragTo: number | null = null;
  let scrollTop = 0;
  const visibleCount = Math.min(pageSize, items.length);

  const rt = await setupPrompt(2 + visibleCount, config);
  const padWidth = String(items.length).length;

  const yToIndex = (y: number): number | null => {
    const relY = y - (rt.anchorRow + 1);
    if (relY < 0 || relY >= visibleCount) return null;
    const idx = scrollTop + relY;
    if (idx < 0 || idx >= items.length) return null;
    return idx;
  };

  const isLockedItem = (it: ReorderOption<T>) => it.locked === true;

  /**
   * Visual width of the widest action chip — use visualWidth, not
   * String#length, so Hangul/CJK/emoji action labels (e.g., `[복원]`)
   * pad correctly. `.length` returns UTF-16 code units, which differs
   * from cells the terminal actually paints.
   */
  const maxActionChipWidth = actionMode
    ? Math.max(...actions!.map((a) => visualWidth(`[${a.label ?? a.name}]`)))
    : 0;

  const colorFn = (name: ColorName | undefined) => {
    if (!name) return (s: string) => s;
    return color[name];
  };

  const renderActionChip = (
    item: ReorderOption<T>,
    dimmed: boolean,
  ): string => {
    if (!actionMode) return "";
    const actionName = item.action ?? defaultAction!;
    const action = actionByName.get(actionName);
    const label = action?.label ?? actionName;
    const chipStr = `[${label}]`;
    // Pad in *visual* columns, not code units.
    const padding = " ".repeat(
      Math.max(0, maxActionChipWidth - visualWidth(chipStr)),
    );
    const padded = chipStr + padding;
    if (dimmed) return color.dim(padded) + " ";
    return colorFn(action?.color)(padded) + " ";
  };

  const render = () => {
    // While mouse-dragging, follow the cursor so a drag past the visible
    // window auto-scrolls. Otherwise track the focused row as before.
    const focus = dragTo ?? grabbed ?? highlighted;
    if (focus < scrollTop) scrollTop = focus;
    if (focus >= scrollTop + visibleCount) {
      scrollTop = focus - visibleCount + 1;
    }

    const lines: string[] = [];

    const isDragging = dragFrom !== null;
    let hintText: string;
    if (hideHint) {
      hintText = "";
    } else if (isDragging) {
      hintText = color.dim(" (release to drop · esc to cancel)");
    } else if (grabbed !== null) {
      hintText = color.dim(" (↑↓ to move · space to drop · esc to cancel)");
    } else if (actionMode) {
      // Show the action hotkeys in the header so users discover them
      // without consulting docs. Truncated to a reasonable length —
      // long action lists get a generic note instead.
      const keysSummary = actions!
        .map((a) => `${a.key}=${a.name}`)
        .join(" ");
      const keysHint =
        keysSummary.length > 50
          ? `${actions!.length} actions available`
          : keysSummary;
      hintText = color.dim(` (drag to reorder · ${keysHint} · enter to confirm)`);
    } else {
      hintText = color.dim(" (drag with mouse · space to grab · enter to confirm)");
    }
    const heldIdx = isDragging ? dragFrom! : grabbed;
    const grabIndicator =
      heldIdx !== null
        ? " " + color.yellow(color.bold(`◆ holding #${heldIdx + 1}`))
        : "";
    lines.push(
      `${color.cyan(symbols.question)} ${color.bold(message)}${grabIndicator}${hintText}`,
    );

    const end = Math.min(scrollTop + visibleCount, items.length);
    for (let i = scrollTop; i < end; i++) {
      const item = items[i]!;
      const num = String(i + 1).padStart(padWidth, " ");
      const isGrabbed = i === grabbed;
      const isDragOrigin = isDragging && i === dragFrom;
      const isDropTarget = isDragging && i === dragTo && i !== dragFrom;
      const isFocused = i === highlighted && grabbed === null && !isDragging;
      const locked = isLockedItem(item);

      let pointer: string;
      if (isGrabbed || isDragOrigin) pointer = color.yellow("▶");
      else if (isDropTarget) pointer = color.cyan("▷");
      else if (isFocused) pointer = color.cyan(symbols.pointer);
      else pointer = " ";

      let handle: string;
      // Keep all three states the same visual width so locked rows
      // don't shift one column right of normal rows (🔒 was width 2
      // while ⠿ is width 1 — that's a layout bug).
      if (locked) handle = color.red("⠿");
      else if (isGrabbed || isDragOrigin) handle = color.yellow("⠿");
      else if (isDropTarget) handle = color.cyan("⠿");
      else handle = color.dim("⠿");

      // Action chip — `[pick]`, `[squash]`, etc. Dimmed when the row
      // is locked (action toggles disabled there anyway).
      const chip = renderActionChip(item, locked);

      // Strike-through for actions like `drop` so the user sees at
      // a glance that the commit is being removed.
      const actionEntry = actionMode
        ? actionByName.get(item.action ?? defaultAction!)
        : undefined;
      const struck = actionEntry?.strike === true;

      let label = item.label;
      if (struck) label = color.strike(color.dim(label));
      else if (locked) label = color.dim(label);
      else if (isGrabbed || isDragOrigin)
        label = color.yellow(color.bold(label));
      else if (isDropTarget) label = color.cyan(color.bold(label));
      else if (isFocused) label = color.cyan(label);

      const numStr = color.dim(`${num}.`);
      // Strike the hint too when the action is destructive (e.g. drop),
      // otherwise a struck label next to an un-struck hint reads as a
      // partial deletion that's confusing in the rebase preview.
      const hint = item.hint
        ? " " +
          (struck
            ? color.strike(color.dim(item.hint))
            : color.dim(item.hint))
        : "";

      lines.push(`${pointer} ${numStr} ${handle}  ${chip}${label}${hint}`);
    }

    if (items.length > visibleCount) {
      const above = scrollTop;
      const below = items.length - end;
      const parts: string[] = [];
      if (above > 0) parts.push(`↑${above} more`);
      if (below > 0) parts.push(`↓${below} more`);
      lines.push("  " + color.dim(parts.join(" · ")));
    }

    rt.render(lines.join("\n"));
  };

  return new Promise<T[] | ReorderActionResult<T>[]>((resolve, reject) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      rt.input.removeListener("data", onData);
      rt.cleanup();
      // Summary line: with actions, show action-tagged items so users
      // see the rebase plan as they confirmed it.
      let display: string;
      if (actionMode) {
        const summary = items
          .map((it) => `${it.action ?? defaultAction}:${it.label}`)
          .join(" · ");
        display =
          summary.length > 60
            ? `${items.length} items, ${items.filter((it) => (it.action ?? defaultAction) !== defaultAction).length} action(s)`
            : summary;
      } else {
        const summary = items.map((i) => i.label).join(" → ");
        display =
          summary.length > 60 ? `${items.length} items reordered` : summary;
      }
      rt.output.write(
        `${color.green(symbols.check)} ${color.bold(message)} ${color.dim("›")} ${color.cyan(display)}\n`,
      );
      if (actionMode) {
        resolve(
          items.map((it) => ({
            value: it.value,
            action: it.action ?? defaultAction!,
          })),
        );
      } else {
        resolve(items.map((it) => it.value));
      }
    };

    const cancel = () => {
      if (settled) return;
      settled = true;
      rt.input.removeListener("data", onData);
      rt.cleanup();
      rt.output.write(`${color.red(symbols.cross)} ${color.bold(message)}\n`);
      reject(new CancelledError());
    };

    /** Find a non-locked target step in given direction. */
    const stepHighlight = (dir: -1 | 1): number => {
      let i = highlighted + dir;
      while (i >= 0 && i < items.length) {
        if (!isLockedItem(items[i]!)) return i;
        i += dir;
      }
      return highlighted;
    };

    const moveDirection = (delta: -1 | 1) => {
      if (grabbed !== null) {
        const target = grabbed + delta;
        if (target < 0 || target >= items.length) return;
        if (isLockedItem(items[target]!)) return;
        const { result, newIndex } = reorderArrayWithIndex(
          items,
          grabbed,
          target,
          isLockedItem,
        );
        items = result;
        grabbed = newIndex;
        highlighted = newIndex;
      } else {
        const next = stepHighlight(delta);
        if (next === highlighted) return;
        highlighted = next;
      }
      render();
    };

    const mouseBuf = new MouseBuffer();

    const onData = (raw: Buffer | string) => {
      // ---- Mouse: drag-and-drop core (split-safe via MouseBuffer) ----
      const events = mouseBuf.feed(raw);
      for (const ev of events) {
        if (ev.button === "wheel-up") {
          if (grabbed === null) moveDirection(-1);
          continue;
        }
        if (ev.button === "wheel-down") {
          if (grabbed === null) moveDirection(1);
          continue;
        }

        // Drop detection must come first AND must not require button=left.
        // In SGR mode (1006), release is signalled by the trailing `m`
        // (mapped to `pressed: false`). Most terminals echo the original
        // button on release, but some older xterm-derived ones report
        // release with btn=3 ("none"). Gating drop on button=left
        // silently swallows those releases, stranding `dragFrom` set
        // forever and breaking every subsequent interaction.
        if (!ev.pressed && !ev.drag && dragFrom !== null) {
          const from = dragFrom;
          const to = dragTo ?? dragFrom;
          if (to !== from) {
            const { result, newIndex } = reorderArrayWithIndex(
              items,
              from,
              to,
              isLockedItem,
            );
            items = result;
            highlighted = newIndex;
          }
          dragFrom = null;
          dragTo = null;
          render();
          continue;
        }

        if (ev.button === "left") {
          if (ev.pressed && !ev.drag) {
            const idx = yToIndex(ev.y);
            if (idx !== null && !isLockedItem(items[idx]!)) {
              // Start a mouse drag. Items stay put — we only paint a drop
              // indicator. The actual splice happens on release. This keeps
              // the list visually stable during the drag (vs. a live swap
              // that re-shuffles every row on every motion event).
              dragFrom = idx;
              dragTo = idx;
              highlighted = idx;
              render();
            }
            continue;
          }

          if (ev.pressed && ev.drag && dragFrom !== null) {
            // Track the drop target as the cursor moves — clamp to the
            // valid index range so a drag off the top/bottom of the list
            // still snaps the indicator to the nearest reachable row.
            const target = yToIndex(ev.y);
            let clamped =
              target !== null
                ? target
                : ev.y <= rt.anchorRow
                  ? scrollTop
                  : Math.min(items.length - 1, scrollTop + visibleCount - 1);
            // Stop the indicator at locked rows between dragFrom and the
            // hovered row, matching what reorderArrayWithIndex would do on
            // commit. Without this, the drop preview can point at a row
            // the actual splice can never reach.
            if (clamped !== dragFrom) {
              if (dragFrom < clamped) {
                for (let i = dragFrom + 1; i <= clamped; i++) {
                  if (isLockedItem(items[i]!)) {
                    clamped = i - 1;
                    break;
                  }
                }
              } else {
                for (let i = dragFrom - 1; i >= clamped; i--) {
                  if (isLockedItem(items[i]!)) {
                    clamped = i + 1;
                    break;
                  }
                }
              }
            }
            if (clamped !== dragTo) {
              dragTo = clamped;
              highlighted = clamped;
              render();
            }
            continue;
          }

          // Release case handled by the button-agnostic drop branch above.
        }
      }

      // ---- Keyboard (key bytes preserved by MouseBuffer) ----
      const keyData = mouseBuf.consumeRemaining();
      if (!keyData) return;
      const k = parseKey(keyData);
      if (!k) return;

      // While a mouse drag is in flight, lock the keyboard down to just
      // the abort/reset keys. Anything else (space, arrows, enter, …)
      // would mutate `grabbed` / `highlighted` / `items` and collide
      // with the drag's drop preview, leaving the prompt in a state the
      // user didn't ask for.
      if (dragFrom !== null) {
        if (k.key === "esc") {
          // Restore focus to the drag origin so the user lands back
          // where they started, not on the last-hovered drop target.
          highlighted = dragFrom;
          dragFrom = null;
          dragTo = null;
          render();
        } else if (k.key === "ctrl-c" || k.key === "ctrl-d") {
          cancel();
        } else if (
          k.key === "char" &&
          (k.char === "r" || k.char === "R") &&
          // Only treat 'r' as reset if it isn't a registered action key
          // (e.g., 'r' for "reword" in a git-rebase action set). Without
          // this guard, drag-mode would silently swallow an action-key
          // press AND fire the reset, which is doubly wrong.
          !(actionMode && actionByKey.has("r"))
        ) {
          items = original.slice();
          grabbed = null;
          dragFrom = null;
          dragTo = null;
          highlighted = Math.min(highlighted, items.length - 1);
          render();
        }
        return;
      }

      switch (k.key) {
        case "up":
          moveDirection(-1);
          break;
        case "down":
          moveDirection(1);
          break;
        case "home": {
          const firstFree = items.findIndex((it) => !isLockedItem(it));
          if (firstFree === -1) break;
          if (grabbed !== null) {
            const { result, newIndex } = reorderArrayWithIndex(
              items,
              grabbed,
              firstFree,
              isLockedItem,
            );
            items = result;
            grabbed = newIndex;
            highlighted = newIndex;
          } else {
            highlighted = firstFree;
          }
          render();
          break;
        }
        case "end": {
          let lastFree = -1;
          for (let i = items.length - 1; i >= 0; i--) {
            if (!isLockedItem(items[i]!)) {
              lastFree = i;
              break;
            }
          }
          if (lastFree === -1) break;
          if (grabbed !== null) {
            const { result, newIndex } = reorderArrayWithIndex(
              items,
              grabbed,
              lastFree,
              isLockedItem,
            );
            items = result;
            grabbed = newIndex;
            highlighted = newIndex;
          } else {
            highlighted = lastFree;
          }
          render();
          break;
        }
        case "pageup": {
          // Batch the page-step into one render so the screen doesn't
          // flicker through intermediate states, and stop early if we
          // can't move further (avoids the visibleCount-loop wasting CPU
          // when blocked by a lock or the top of the list).
          for (let i = 0; i < visibleCount; i++) {
            const before = grabbed ?? highlighted;
            if (grabbed !== null) {
              const target = grabbed - 1;
              if (target < 0 || isLockedItem(items[target]!)) break;
              const { result, newIndex } = reorderArrayWithIndex(
                items,
                grabbed,
                target,
                isLockedItem,
              );
              items = result;
              grabbed = newIndex;
              highlighted = newIndex;
            } else {
              const next = stepHighlight(-1);
              if (next === highlighted) break;
              highlighted = next;
            }
            if ((grabbed ?? highlighted) === before) break;
          }
          render();
          break;
        }
        case "pagedown": {
          for (let i = 0; i < visibleCount; i++) {
            const before = grabbed ?? highlighted;
            if (grabbed !== null) {
              const target = grabbed + 1;
              if (target >= items.length || isLockedItem(items[target]!))
                break;
              const { result, newIndex } = reorderArrayWithIndex(
                items,
                grabbed,
                target,
                isLockedItem,
              );
              items = result;
              grabbed = newIndex;
              highlighted = newIndex;
            } else {
              const next = stepHighlight(1);
              if (next === highlighted) break;
              highlighted = next;
            }
            if ((grabbed ?? highlighted) === before) break;
          }
          render();
          break;
        }
        case "space":
          if (grabbed === null) {
            if (!isLockedItem(items[highlighted]!)) {
              grabbed = highlighted;
            }
          } else {
            grabbed = null;
          }
          render();
          break;
        // parseKey() splits "a"/"y"/"n" out as their own keys (legacy
        // — they used to mean specific things), but for action mode
        // we want them treated as plain chars too. Group them with
        // the generic char case so an action hotkey like 'a' still
        // works.
        case "char":
        case "a":
        case "y":
        case "n": {
          // Action hotkey takes precedence over reset when the same
          // letter (e.g. 'r' for "reword") is registered as an action.
          if (actionMode) {
            const action = actionByKey.get(k.char.toLowerCase());
            if (action) {
              const item = items[highlighted];
              if (item && !isLockedItem(item)) {
                items = [
                  ...items.slice(0, highlighted),
                  { ...item, action: action.name },
                  ...items.slice(highlighted + 1),
                ];
                render();
              }
              break;
            }
          }
          if (k.char === "r" || k.char === "R") {
            items = original.slice();
            grabbed = null;
            dragFrom = null;
            dragTo = null;
            highlighted = Math.min(highlighted, items.length - 1);
            render();
          }
          break;
        }
        case "enter":
          finish();
          break;
        case "esc":
          if (grabbed !== null) {
            grabbed = null;
            render();
          } else {
            cancel();
          }
          break;
        case "ctrl-c":
        case "ctrl-d":
          cancel();
          break;
      }
    };

    rt.onAbort(() => {
      if (settled) return;
      settled = true;
      rt.input.removeListener("data", onData);
      reject(new CancelledError("Aborted"));
    });

    rt.input.on("data", onData);
    render();
  });
}
