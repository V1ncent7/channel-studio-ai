/**
 * Toast — UIUX-SPEC §3 "Toast" (right-bottom cool notice, 4 kinds, ≤3 stack).
 *
 * SHAPE: this module exports a `toast(message, options?)` FUNCTION rather
 * than a Component class. UIUX treats toasts as a singleton notification
 * surface ("there is exactly one toast root, anywhere in the page") so
 * handing callers a class would invite multiple roots and ordering bugs.
 *
 * Lazy mount: the first call to `toast()` creates `<div id="toast-root">`
 * and appends it to `document.body`. Subsequent calls reuse the same
 * root. We DO NOT mount eagerly at module load because in test runs the
 * module is imported by lots of files; eager mount would litter happy-dom
 * with empty roots.
 *
 * Stack limit: 3 simultaneous toasts. The oldest is popped (immediate
 * removal — no fade-out) to make room. UIUX accepts that abrupt removal
 * because the cap exists precisely to bound visual noise.
 *
 * Auto-dismiss: default 3500ms, after which the toast fades 120ms and
 * detaches. `timeout: 0` disables auto-dismiss (caller is responsible
 * for closing — typically used with an `action`).
 *
 * Action button: optional. Renders to the right of the message. Click
 * fires `onClick` and dismisses the toast immediately.
 *
 * Keyboard: ESC closes ALL active toasts. The handler is bound on the
 * root once (during lazy mount) and never re-bound, because we never
 * tear the root down.
 *
 * Accessibility: toast root has `aria-live="polite"`. We do NOT use
 * `assertive` because UIUX §3 calls these "cool" notices — interrupting
 * the screen-reader flow would be hostile.
 *
 * Why we keep this OUTSIDE the Component class hierarchy:
 *   Component<P> assumes a host element provided by the caller and a
 *   render-on-update lifecycle. The toast surface is fire-and-forget:
 *   each call appends one short-lived node, no patching. Forcing it
 *   through Component would mean a mock host per call and a
 *   destroy-after-fade dance — worse ergonomics for callers.
 */

const ROOT_ID = "toast-root";
const MAX_STACK = 3;
const DEFAULT_TIMEOUT_MS = 3500;
const FADE_OUT_MS = 120;

export type ToastKind = "info" | "ok" | "warn" | "err";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  kind?: ToastKind;
  /** ms before auto-dismiss. 0 disables auto-dismiss. */
  timeout?: number;
  action?: ToastAction;
}

const VALID_KINDS: ReadonlySet<ToastKind> = new Set<ToastKind>([
  "info",
  "ok",
  "warn",
  "err"
]);

const safeKind = (v: ToastKind | undefined): ToastKind =>
  v && VALID_KINDS.has(v) ? v : "info";

interface ActiveToast {
  el: HTMLElement;
  timer: ReturnType<typeof setTimeout> | null;
}

const active: ActiveToast[] = [];
let rootRef: HTMLElement | null = null;

/**
 * Locally-namespaced HTML escapes — duplicated from lib/escape.ts to
 * keep the toast module from importing escape and creating a circular
 * dependency on future lib expansion. The trade-off is two ~6-line
 * helpers; cheaper than a refactor-blocker later.
 */
const escHtml = (raw: unknown): string =>
  String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const escAttr = (raw: unknown): string => escHtml(raw).replace(/`/g, "&#96;");

/**
 * Lazy create the root container. Idempotent. The `aria-live` attribute
 * is only set once (the first call) so we don't churn the screen-reader
 * announcement queue on each toast().
 */
const ensureRoot = (): HTMLElement => {
  if (rootRef && rootRef.isConnected) return rootRef;

  const existing = document.getElementById(ROOT_ID);
  if (existing) {
    rootRef = existing;
    return existing;
  }

  const root = document.createElement("div");
  root.id = ROOT_ID;
  root.setAttribute("aria-live", "polite");
  root.setAttribute("aria-atomic", "false");
  document.body.appendChild(root);

  // ESC dismisses all active toasts. Bound once on document — the root
  // is intentionally never destroyed (UIUX expects a stable surface),
  // so a single document-level handler is fine.
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && active.length > 0) {
      // Snapshot the array — `removeToast` mutates `active`.
      [...active].forEach((t) => removeToast(t));
    }
  });

  rootRef = root;
  return root;
};

const removeToast = (entry: ActiveToast): void => {
  if (entry.timer) {
    clearTimeout(entry.timer);
    entry.timer = null;
  }
  // Fade out, then detach. If the node is already detached (e.g.
  // happy-dom teardown), bail silently.
  const {el} = entry;
  if (!el.isConnected) {
    const idx = active.indexOf(entry);
    if (idx >= 0) active.splice(idx, 1);
    return;
  }

  el.dataset.state = "leaving";
  setTimeout(() => {
    el.remove();
    const idx = active.indexOf(entry);
    if (idx >= 0) active.splice(idx, 1);
  }, FADE_OUT_MS);
};

/**
 * Drop the oldest toast(s) until we're under the cap. Used when the
 * caller exceeds MAX_STACK. We immediate-remove (no fade) so the new
 * toast slots in instantly.
 */
const enforceStackLimit = (): void => {
  while (active.length >= MAX_STACK) {
    const oldest = active.shift();
    if (oldest) {
      if (oldest.timer) clearTimeout(oldest.timer);
      oldest.el.remove();
    }
  }
};

/**
 * Append a new toast notification. Returns void — callers don't manage
 * the toast handle directly; if they need to dismiss programmatically
 * before timeout, they use `timeout: 0` plus their own `action.onClick`.
 */
export const toast = (message: string, options: ToastOptions = {}): void => {
  // Defensive: guard against module loading in non-DOM contexts. The
  // SSR / SPA pre-hydrate window would crash without this.
  if (typeof document === "undefined") return;

  const root = ensureRoot();
  const kind = safeKind(options.kind);
  const timeout =
    typeof options.timeout === "number" ? options.timeout : DEFAULT_TIMEOUT_MS;

  enforceStackLimit();

  const el = document.createElement("div");
  el.className = "toast";
  el.dataset.kind = kind;
  el.dataset.state = "entering";
  el.setAttribute("role", "status");

  const actionHtml = options.action
    ? `<button class="toast__action" type="button" data-toast-action="1">${escHtml(
        options.action.label
      )}</button>`
    : "";
  el.innerHTML = `<span class="toast__bar" data-kind="${escAttr(
    kind
  )}" aria-hidden="true"></span><span class="toast__msg">${escHtml(
    message
  )}</span>${actionHtml}`;

  const entry: ActiveToast = {el, timer: null};

  if (options.action) {
    const btn = el.querySelector<HTMLButtonElement>("[data-toast-action]");
    if (btn) {
      btn.addEventListener("click", () => {
        try {
          options.action?.onClick();
        } finally {
          removeToast(entry);
        }
      });
    }
  }

  if (timeout > 0) {
    entry.timer = setTimeout(() => removeToast(entry), timeout);
  }

  root.appendChild(el);
  active.push(entry);

  // Promote from "entering" to "visible" on next frame so the CSS
  // transition fires. We use rAF when available, otherwise a 0-ms
  // setTimeout (happy-dom and old browsers).
  const promote = (): void => {
    el.dataset.state = "visible";
  };
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(promote);
  } else {
    setTimeout(promote, 0);
  }
};

/**
 * Test-only escape hatch. NOT exported from package barrels — only the
 * `__tests__` directory imports it. Lets a test reset module state
 * between cases without restarting the worker.
 */
export const __resetToastForTest = (): void => {
  for (const t of active) {
    if (t.timer) clearTimeout(t.timer);
    t.el.remove();
  }
  active.length = 0;
  if (rootRef) {
    rootRef.remove();
    rootRef = null;
  }
  const stale = document.getElementById(ROOT_ID);
  if (stale) stale.remove();
};
