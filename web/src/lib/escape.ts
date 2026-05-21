/**
 * HTML / attribute escape utilities (AMENDMENTS R3).
 *
 * Why this exists:
 *   Channel Studio's components render with `el.innerHTML = template-string`
 *   so every `${var}` interpolation is an XSS vector unless we systematically
 *   escape. The legacy `web/editor.js:41` bug (R5) shipped raw user idea text
 *   into `innerHTML` — same shape, different file. R3 mandates one canonical
 *   pair of escape helpers and a basecomponent jsdoc that says "don't roll
 *   your own".
 *
 * Two escape contexts, two functions:
 *   - HTML body context (between tags): &, <, > are fatal. Quotes are not
 *     strictly required but we escape both to keep the output safe to splice
 *     into either context interchangeably.
 *   - Attribute context (inside `attr="..."`): more aggressive — backtick
 *     and single-quote also matter because some old browsers + edge cases
 *     accept unquoted or backtick-quoted attributes. The OWASP rule of
 *     thumb is "escape everything that isn't alnum if you're not sure".
 *
 * Both functions coerce `null` / `undefined` → empty string. We do NOT
 * coerce other falsy values (0, false) to empty — the caller almost always
 * means to render them as "0" / "false".
 *
 * Trade-offs:
 *   We chose chained `.replace` over a single regex because each replacement
 *   stays trivially auditable (the regex form scrambles intent). The cost is
 *   5 passes over the string per call; benchmarks at our card-render scale
 *   (≤ 3000 cards × ~80 chars) put this comfortably under 1 ms total — not
 *   the bottleneck.
 */

/**
 * Escape a string for safe interpolation into HTML body text.
 *
 * Replaces `&`, `<`, `>`, `"`, `'` with their named/numeric entities.
 *
 * @example
 *   `<h3>${escapeHtml(entry.idea)}</h3>`  // safe even if idea has "<script>"
 */
export const escapeHtml = (raw: unknown): string =>
  String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/**
 * Escape a string for safe interpolation into an HTML attribute value.
 *
 * Stricter than `escapeHtml`: also escapes the backtick character to defend
 * against legacy browsers (and edge-case parsers) that treat backticks as
 * attribute delimiters. Use this for ALL `attr="${var}"` interpolations,
 * including `data-*`, `aria-*`, `class`, `style`, and `href`.
 *
 * Note: this does NOT validate URL schemes — escaping a `javascript:` URL
 * just produces a safely-quoted `javascript:` string. For URL contexts you
 * also need to validate the scheme allowlist (caller responsibility).
 *
 * @example
 *   `<button data-state="${escapeAttr(state)}">`
 */
export const escapeAttr = (raw: unknown): string =>
  String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/`/g, "&#96;");
