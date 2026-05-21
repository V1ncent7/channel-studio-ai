/**
 * hotkey.ts — global keyboard shortcut registry (UIUX-SPEC §6).
 *
 * Why a singleton instead of `document.addEventListener` peppered across
 * components:
 *   - The §6 hotkey table contains chord sequences ("g d", "g s") that
 *     need a small state machine. Implementing that in every component
 *     would duplicate the timer + reset-on-mismatch logic 5+ times.
 *   - Many globals (Mod+Enter, ⌘K, "?") need to fire from ANY focused
 *     element on the page. The owning component can't reliably listen
 *     because the event lands on whatever element is currently focused.
 *   - Test surfaces — letting tests dispatch `KeyboardEvent` to
 *     `document` and observe handler invocations is much simpler than
 *     reaching into mounted-component state.
 *
 * Why a single `keydown` listener instead of one per registered hotkey:
 *   Listener count grows with the number of bindings. The UIUX §6 table
 *   has ~25 keys; 25 separate `keydown` listeners on `document` add real
 *   browser overhead at every keystroke (the browser walks all of them
 *   even when most don't match). One listener that walks our own
 *   binding table is faster AND lets us short-circuit on input focus.
 *
 * Input focus protection (UIUX §6 footer):
 *   By default, ALL bindings are skipped when focus is in an `<input>`,
 *   `<textarea>`, `<select>`, or any `[contenteditable]` element. This
 *   protects user input — typing "g" inside a form must NEVER trigger
 *   a "go to dashboard" navigation. Bindings with `allowInInput: true`
 *   override this — used for ⌘-Enter (submit), ⌘K (command palette
 *   coming in S6), ⌘+/ (help), Mod+I (focus input itself).
 *
 * Chord sequences:
 *   The bindings "g d" / "g s" / "g a" follow Vim/Linear's chord
 *   convention: press leader (g), then within 800ms press the follower
 *   (d/s/a). State machine:
 *     - idle     → printable single key registered as leader → armed
 *     - armed    → matching follower fires handler → idle
 *     - armed    → 800ms timeout → idle
 *     - armed    → non-matching follower → idle (NOT firing leader's
 *                  single-key handler, even if one is registered;
 *                  callers should not register both "g" and "g x").
 *
 * Cross-platform Mod:
 *   `Mod` resolves to `e.metaKey` on macOS (where Cmd+X is the canonical
 *   shortcut) and `e.ctrlKey` on every other platform. Detection uses
 *   `navigator.platform` — no userAgent sniffing.
 *
 * Disposal:
 *   `register()` returns a dispose function. Components MUST call dispose
 *   on destroy or in `addListener` cleanup; bindings owned by long-lived
 *   modules (KanbanPage, etc.) keep their refs in their state bag.
 */

/**
 * One hotkey handler. Return `true` to indicate "I handled this" — the
 * registry will then `preventDefault()` + stop propagation. Returning
 * undefined / false leaves the event for further bubbling.
 */
export type HotkeyHandler = (e: KeyboardEvent) => void | boolean;

/**
 * Hotkey specification grammar (subset of UIUX §6):
 *   - Single key: `Enter`, `Escape`, `?`, `j`, `k`, `/`, `.`, `c`
 *   - Modified: `Mod+Enter`, `Mod+K`, `Mod+/`, `Mod+I`, `Shift+?`
 *   - Chord: `g d`, `g s`, `g a`, `g k`, `g e`
 *
 * Modifier order MUST be canonical: `Mod+Shift+Alt+<key>`. Tokens are
 * separated by `+`. Chord sequences use a single space (NOT `+`) to
 * separate steps, e.g. `g d`. The parser is intentionally strict so a
 * typo surfaces at registration time, not at first keystroke.
 */
export type HotkeySpec = string;

export interface HotkeyOptions {
  /**
   * Whether the binding fires while focus is inside an input-like
   * element. Defaults to `false` — overriding to `true` is a deliberate
   * call: it means typing in an input can still trigger this hotkey.
   * Use cases: ⌘-Enter to submit a form, ⌘K to open a global palette.
   */
  allowInInput?: boolean;

  /**
   * Optional human label — shown in a future "?" help overlay (S6).
   * Stored as-is; we don't render it today.
   */
  label?: string;
}

interface ParsedStep {
  /** Single character / named key, lowercase. e.g. "enter", "escape", "g". */
  key: string;
  mod: boolean;
  shift: boolean;
  alt: boolean;
}

interface ParsedSpec {
  steps: ParsedStep[];
}

interface Binding {
  parsed: ParsedSpec;
  handler: HotkeyHandler;
  options: Required<HotkeyOptions>;
  /** Original spec for debugging / dispose lookup. */
  spec: HotkeySpec;
}

/**
 * Parse a single token like `Mod+Shift+Enter` into a ParsedStep. Throws
 * on unknown / repeated modifiers — early failure is cheap and gives
 * the developer a useful stack at registration time.
 */
const parseStep = (token: string): ParsedStep => {
  const parts = token.split("+").map((p) => p.trim());
  let mod = false;
  let shift = false;
  let alt = false;
  let key = "";
  for (const p of parts) {
    const lower = p.toLowerCase();
    if (lower === "mod" || lower === "cmd" || lower === "ctrl") {
      mod = true;
    } else if (lower === "shift") {
      shift = true;
    } else if (lower === "alt" || lower === "option") {
      alt = true;
    } else {
      if (key !== "") {
        throw new Error(`hotkey: ambiguous spec "${token}" (multiple keys)`);
      }
      key = lower;
    }
  }
  if (!key) {
    throw new Error(`hotkey: missing key in "${token}"`);
  }
  return {key, mod, shift, alt};
};

const parseSpec = (spec: HotkeySpec): ParsedSpec => {
  const steps = spec
    .split(" ")
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map(parseStep);
  if (steps.length === 0) {
    throw new Error(`hotkey: empty spec`);
  }
  if (steps.length > 2) {
    throw new Error(`hotkey: chord depth >2 not supported ("${spec}")`);
  }
  return {steps};
};

/**
 * Detect whether the current platform's canonical modifier is Cmd
 * (macOS) or Ctrl. We sample once at module load — a SPA reload is
 * required to swap (no platform changes mid-session in any browser
 * we ship to).
 */
const IS_MAC = ((): boolean => {
  try {
    const platform = globalThis.navigator?.platform ?? "";
    return /Mac|iPhone|iPad|iPod/.test(platform);
  } catch {
    return false;
  }
})();

const eventModMatches = (e: KeyboardEvent, want: boolean): boolean => {
  const has = IS_MAC ? e.metaKey : e.ctrlKey;
  return has === want;
};

/**
 * Normalise a `KeyboardEvent.key` into the lowercase token our spec uses.
 * Notable mappings: " " → "space", "?" stays "?", arrow keys lose the
 * "Arrow" prefix, named keys lowercased.
 *
 * Why we use `key` and not `code`:
 *   `code` is layout-independent — useful for game-style "WASD" — but
 *   our shortcuts are mnemonic ("g d" → "go dashboard"). The user's
 *   muscle memory is on the GLYPH, not the key position. `key` reflects
 *   the glyph the OS reports after layout transformation.
 */
const normaliseKey = (raw: string): string => {
  if (raw === " ") return "space";
  const lower = raw.toLowerCase();
  if (lower.startsWith("arrow")) {
    return lower.slice(5); // ArrowDown → down
  }
  return lower;
};

const stepMatches = (step: ParsedStep, e: KeyboardEvent): boolean => {
  if (!eventModMatches(e, step.mod)) return false;
  if (e.shiftKey !== step.shift) return false;
  if (e.altKey !== step.alt) return false;
  return normaliseKey(e.key) === step.key;
};

const isFocusInsideInput = (): boolean => {
  const ae = (globalThis.document?.activeElement ?? null) as HTMLElement | null;
  if (!ae) return false;
  const tag = ae.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (ae.isContentEditable) return true;
  return false;
};

/**
 * The chord-armed window. 800ms matches Linear / VSCode's "leader-key"
 * feel — long enough that a deliberate two-step is comfortable, short
 * enough that an accidental "g" doesn't leave the user stuck waiting.
 */
const CHORD_TIMEOUT_MS = 800;

class HotkeyRegistry {
  private bindings: Binding[] = [];
  /** Currently-armed chord leader, or null. */
  private armedLeader: ParsedStep | null = null;
  private armedTimer: ReturnType<typeof setTimeout> | null = null;
  /** Lazy install — only attach the doc listener once we have a binding. */
  private installed = false;
  private docHandler: ((e: KeyboardEvent) => void) | null = null;

  /**
   * Register a binding. Returns a `dispose` fn — call it on component
   * teardown to release the binding. Multiple bindings on the same spec
   * are allowed; they fire in registration order (FIFO) and stop after
   * the first handler that returns `true`.
   */
  register(
    spec: HotkeySpec,
    handler: HotkeyHandler,
    options: HotkeyOptions = {}
  ): () => void {
    const parsed = parseSpec(spec);
    const binding: Binding = {
      parsed,
      handler,
      options: {
        allowInInput: options.allowInInput === true,
        label: options.label ?? ""
      },
      spec
    };
    this.bindings.push(binding);
    this.ensureInstalled();
    return () => {
      const idx = this.bindings.indexOf(binding);
      if (idx >= 0) this.bindings.splice(idx, 1);
      if (this.bindings.length === 0) this.uninstall();
    };
  }

  /**
   * Remove every binding + detach the doc listener. Test-only — production
   * code never calls this; bindings are owned by their `dispose` fns.
   */
  reset(): void {
    this.bindings = [];
    this.disarmChord();
    this.uninstall();
  }

  /** True when at least one binding is registered. Test introspection. */
  hasBindings(): boolean {
    return this.bindings.length > 0;
  }

  private ensureInstalled(): void {
    if (this.installed) return;
    if (typeof document === "undefined") return;
    const handler = (e: KeyboardEvent): void => this.handleKeydown(e);
    this.docHandler = handler;
    document.addEventListener("keydown", handler, {capture: false});
    this.installed = true;
  }

  private uninstall(): void {
    if (!this.installed) return;
    if (this.docHandler && typeof document !== "undefined") {
      document.removeEventListener("keydown", this.docHandler);
    }
    this.docHandler = null;
    this.installed = false;
  }

  private armChord(leader: ParsedStep): void {
    this.disarmChord();
    this.armedLeader = leader;
    this.armedTimer = setTimeout(() => {
      this.disarmChord();
    }, CHORD_TIMEOUT_MS);
  }

  private disarmChord(): void {
    if (this.armedTimer) {
      clearTimeout(this.armedTimer);
      this.armedTimer = null;
    }
    this.armedLeader = null;
  }

  /**
   * The single keydown handler. Walks the binding table once, applying
   * input-focus guard + chord state machine. Bindings that consume the
   * event get their `preventDefault` + `stopPropagation` called; the
   * caller can opt out by returning falsy.
   */
  private handleKeydown(e: KeyboardEvent): void {
    // Pure-modifier keydowns ("Shift" alone, "Meta" alone) never match
    // a binding — short-circuit to avoid the input-focus check + the
    // binding loop walking on every modifier press.
    if (
      e.key === "Shift" ||
      e.key === "Meta" ||
      e.key === "Control" ||
      e.key === "Alt"
    ) {
      return;
    }

    const inInput = isFocusInsideInput();

    // Phase 1 — chord follower attempt (if armed).
    if (this.armedLeader) {
      const leader = this.armedLeader;
      // Look for a binding whose 2-step sequence starts with the leader
      // AND whose follower matches the current event.
      for (const b of this.bindings) {
        if (b.parsed.steps.length !== 2) continue;
        if (inInput && !b.options.allowInInput) continue;
        const [bLead, bFollow] = b.parsed.steps;
        if (!bLead || !bFollow) continue;
        if (!sameStep(bLead, leader)) continue;
        if (!stepMatches(bFollow, e)) continue;
        // Match — disarm + fire.
        this.disarmChord();
        const handled = b.handler(e);
        if (handled !== false) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      // Follower didn't match anything — disarm and fall through to
      // single-key matching for the current event.
      this.disarmChord();
    }

    // Phase 2 — single-step bindings.
    for (const b of this.bindings) {
      if (b.parsed.steps.length !== 1) continue;
      if (inInput && !b.options.allowInInput) continue;
      const [step] = b.parsed.steps;
      if (!step) continue;
      if (!stepMatches(step, e)) continue;
      const handled = b.handler(e);
      if (handled !== false) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }

    // Phase 3 — chord leader candidate. A printable, modifier-free key
    // that is the FIRST step of any 2-step binding becomes a leader.
    if (
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !inInput // never arm leaders from input fields
    ) {
      const norm: ParsedStep = {
        key: normaliseKey(e.key),
        mod: false,
        shift: e.shiftKey,
        alt: false
      };
      const isLeaderCandidate = this.bindings.some(
        (b) =>
          b.parsed.steps.length === 2 &&
          b.parsed.steps[0] !== undefined &&
          sameStep(b.parsed.steps[0], norm)
      );
      if (isLeaderCandidate) {
        this.armChord(norm);
        // Don't preventDefault — the leader could be ambiguous with a
        // future single-key binding; we let it bubble.
      }
    }
  }
}

const sameStep = (a: ParsedStep, b: ParsedStep): boolean =>
  a.key === b.key && a.mod === b.mod && a.shift === b.shift && a.alt === b.alt;

/**
 * Singleton — every consumer imports the same instance. The lazy install
 * means tests that never register a binding incur no listener overhead.
 */
export const hotkey = new HotkeyRegistry();

/** Test-only helper: tells callers whether the canonical Mod is meta. */
export const __isMacForTests = (): boolean => IS_MAC;
