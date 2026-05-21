/**
 * Component<P> — base class for SPA components (AMENDMENTS R9).
 *
 * Why this class exists, and why subclasses MUST go through `addListener`:
 *
 *   The naive component pattern is `class C { render() { el.innerHTML = ...;
 *   el.querySelector("button").addEventListener("click", h); } }`. Calling
 *   `update(patch)` then re-runs `render`, which assigns `innerHTML` again.
 *   The new innerHTML wipes the OLD button's DOM, so the old listener is
 *   eligible for GC — but ONLY if nothing else holds a reference to the
 *   handler closure. The handler closure typically captures `this`, which
 *   captures other handlers, which capture `this`, and so on. Result:
 *   memory grows linearly with `update()` calls, and the user sees a
 *   browser tab that gets sluggish after a few minutes of SSE updates
 *   (the Kanban refreshes every ~50ms when busy — that's >1000
 *   update() calls per minute).
 *
 *   The fix is to TRACK every listener subscription on `this._listeners`
 *   so we can `removeEventListener` them all before re-rendering. This is
 *   what the `addListener` helper enforces. The constraint on subclasses
 *   is: "never call `target.addEventListener(...)` directly — always go
 *   through `this.addListener(target, ...)`. The PR review checklist
 *   includes a manual grep for raw `addEventListener` inside Component
 *   subclasses; in M3 we'll add a lint rule for this.
 *
 * Lifecycle:
 *   constructor(host, props)
 *     → sets el + props
 *     → calls render() once
 *   update(patch)
 *     → clearListeners()  (removes ALL listeners registered in last render)
 *     → merges patch into props (immutable spread, never mutate this.props)
 *     → calls render()    (subclass re-binds via this.addListener)
 *   destroy()
 *     → clearListeners()
 *     → empties this.el
 *     → marks _destroyed (further update/addListener calls become no-ops)
 *
 * Subclass contract:
 *   - Override `render(): void`. Always reset `this.el.innerHTML` (or use
 *     `replaceChildren`) — never assume previous render's DOM survives.
 *   - Use `this.addListener` for every event subscription. This includes
 *     subscriptions on `window`, `document`, `this.el`, or any descendant
 *     element. The base class clears them ALL on update/destroy.
 *   - For inter-component messaging, use `this.emit(name, detail)` (a thin
 *     wrapper over the `EventTarget` we already extend). Parents subscribe
 *     via `instance.addEventListener(name, h)`. NB: parents should ALSO
 *     route through their own `addListener` to honour their own lifecycle.
 *   - Never mutate `this.props` directly. `update(patch)` is the only way
 *     to change them.
 */

export type Listenable = EventTarget;

type StoredListener = {
  target: Listenable;
  type: string;
  handler: EventListener;
  options: AddEventListenerOptions | undefined;
};

export abstract class Component<P = Record<string, never>> extends EventTarget {
  protected el: HTMLElement;
  protected props: P;
  private _listeners: StoredListener[] = [];
  private _destroyed = false;

  constructor(host: HTMLElement, props: P) {
    super();
    this.el = host;
    this.props = props;
    this.render();
  }

  /**
   * Subclasses MUST override this. The base class calls render() at
   * construction time and on every `update(patch)`. Inside render, build
   * the DOM (via `innerHTML = ...` or `replaceChildren(...)`) and bind
   * listeners with `this.addListener`. Do NOT call `addEventListener`
   * directly on any node from a subclass — see module docstring.
   */
  abstract render(): void;

  /**
   * Bind an event listener that will be auto-removed before the next
   * render and on destroy. Use this in place of the native
   * `target.addEventListener(...)` everywhere inside subclass code.
   *
   * No-op when the component has been destroyed — registering a new
   * listener on a destroyed instance would silently leak it forever.
   */
  protected addListener<K extends keyof HTMLElementEventMap>(
    target: Listenable,
    type: K,
    handler: (ev: HTMLElementEventMap[K]) => void,
    options?: AddEventListenerOptions
  ): void;
  protected addListener(
    target: Listenable,
    type: string,
    handler: EventListener,
    options?: AddEventListenerOptions
  ): void;
  protected addListener(
    target: Listenable,
    type: string,
    handler: EventListener,
    options?: AddEventListenerOptions
  ): void {
    if (this._destroyed) return;
    target.addEventListener(type, handler, options);
    this._listeners.push({target, type, handler, options});
  }

  /**
   * Remove every listener that this component registered via
   * `addListener`. Idempotent — calling twice is safe.
   *
   * Private because callers should NOT manage listener lifecycle by hand:
   * use `update()` or `destroy()`, both of which invoke this.
   */
  private clearListeners(): void {
    for (const {target, type, handler, options} of this._listeners) {
      target.removeEventListener(type, handler, options);
    }
    this._listeners = [];
  }

  /**
   * Apply an immutable patch to props and re-render. Triggers full
   * listener cleanup + re-bind. No-op on destroyed instances.
   *
   * Note that `Partial<P>` is intentionally permissive — passing an empty
   * object is valid and forces a re-render with no prop change. Useful for
   * triggering re-render when an external store value changed but the
   * component's own props happen to be equivalent.
   */
  update(patch: Partial<P>): void {
    if (this._destroyed) return;
    this.clearListeners();
    this.props = {...this.props, ...patch};
    this.render();
  }

  /**
   * Tear down the component: clear listeners, empty the host element,
   * and mark the instance as destroyed. Subsequent calls to update or
   * addListener become no-ops.
   *
   * The host element itself is NOT removed from the DOM — the parent
   * owns that. We just empty it so a new component (or text node) can
   * take over the same host without inheriting our DOM.
   */
  destroy(): void {
    if (this._destroyed) return;
    this._destroyed = true;
    this.clearListeners();
    this.el.replaceChildren();
  }

  /**
   * `true` after `destroy()` has been called. Subclasses may consult this
   * before scheduling deferred work that should not fire on a torn-down
   * instance (e.g. setTimeout callbacks).
   */
  protected get destroyed(): boolean {
    return this._destroyed;
  }

  /**
   * Convenience wrapper for emitting a typed CustomEvent on this
   * component's own EventTarget. Parents subscribe via
   * `instance.addEventListener("activate", h)`.
   */
  protected emit<T>(type: string, detail: T): void {
    this.dispatchEvent(new CustomEvent<T>(type, {detail}));
  }
}
