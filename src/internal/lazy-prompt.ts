/**
 * LazyPrompt — a Promise-shaped wrapper that defers the actual prompt
 * start until the first await / then / catch / finally.
 *
 * Why this exists:
 *   `form({ a: text({...}), b: select({...}) })` only works if the
 *   prompt functions DON'T start running the moment they're called.
 *   Otherwise both `text(...)` and `select(...)` would race for stdin
 *   the instant `form` is being constructed — the second prompt's
 *   raw-mode toggling would step on the first's mid-render.
 *
 *   Wrapping every prompt return value in a LazyPrompt means
 *   construction is cheap (no terminal state touched) and sequential
 *   await inside `form()` actually IS sequential: awaiting the first
 *   starts it, awaiting the second starts it after the first resolves.
 *
 * Outside of form() this is a drop-in for the old Promise<T> return
 * type — the class implements then/catch/finally and is cast to
 * Promise<T> at every call site, so user code that just does
 * `await select(...)` continues to work unchanged.
 *
 * Caching: ensure() memoizes the starter so calling `.then` twice on
 * the same LazyPrompt doesn't start the prompt twice (a corner case
 * but easy to trip if someone passes the value to both `Promise.all`
 * and a direct await).
 */

export class LazyPrompt<T> {
  private p?: Promise<T>;

  constructor(private starter: () => Promise<T>) {}

  private ensure(): Promise<T> {
    return (this.p ??= this.starter());
  }

  then<TResult1 = T, TResult2 = never>(
    onFulfilled?:
      | ((value: T) => TResult1 | PromiseLike<TResult1>)
      | null
      | undefined,
    onRejected?:
      | ((reason: unknown) => TResult2 | PromiseLike<TResult2>)
      | null
      | undefined,
  ): Promise<TResult1 | TResult2> {
    return this.ensure().then(onFulfilled, onRejected);
  }

  catch<TResult = never>(
    onRejected?:
      | ((reason: unknown) => TResult | PromiseLike<TResult>)
      | null
      | undefined,
  ): Promise<T | TResult> {
    return this.ensure().catch(onRejected);
  }

  finally(onFinally?: (() => void) | null | undefined): Promise<T> {
    return this.ensure().finally(onFinally);
  }

  // Make `Object.prototype.toString.call(lazyPrompt)` return
  // "[object Promise]" so libraries that sniff with that pattern
  // accept us as a thenable.
  get [Symbol.toStringTag](): string {
    return "Promise";
  }
}

/**
 * Build a LazyPrompt and present it to TypeScript as a Promise<T>.
 * Every prompt function uses this so external types don't have to
 * know about the wrapper class.
 */
export function lazy<T>(starter: () => Promise<T>): Promise<T> {
  return new LazyPrompt(starter) as unknown as Promise<T>;
}
