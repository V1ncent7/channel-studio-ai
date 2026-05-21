/**
 * Tests for `escapeHtml` and `escapeAttr` (AMENDMENTS R3).
 *
 * Coverage strategy:
 *   - Each "fatal" character (& < > " ' `) gets its own positive case.
 *   - At least one case uses a real-world XSS payload so we have a
 *     regression anchor for the editor.js:41 bug class.
 *   - Edge cases (null, undefined, numbers) ensure we don't throw on
 *     `${var}` interpolation of non-string values.
 */

import {describe, expect, it} from "vitest";

import {escapeAttr, escapeHtml} from "../escape";

describe("escapeHtml", () => {
  it("escapes ampersand", () => {
    expect(escapeHtml("a & b")).toBe("a &amp; b");
  });

  it("escapes less-than", () => {
    expect(escapeHtml("1 < 2")).toBe("1 &lt; 2");
  });

  it("escapes greater-than", () => {
    expect(escapeHtml("2 > 1")).toBe("2 &gt; 1");
  });

  it("escapes double quote", () => {
    expect(escapeHtml('she said "hi"')).toBe("she said &quot;hi&quot;");
  });

  it("escapes single quote", () => {
    expect(escapeHtml("it's fine")).toBe("it&#39;s fine");
  });

  it("neutralises a script-injection payload", () => {
    const payload = "<script>alert('xss')</script>";
    const out = escapeHtml(payload);
    expect(out).not.toContain("<script>");
    expect(out).toContain("&lt;script&gt;");
    expect(out).toContain("&#39;xss&#39;");
  });

  it("coerces null and undefined to empty string", () => {
    expect(escapeHtml(null)).toBe("");
    expect(escapeHtml(undefined)).toBe("");
  });

  it("preserves numeric values as their string form", () => {
    expect(escapeHtml(0)).toBe("0");
    expect(escapeHtml(42)).toBe("42");
  });

  it("ampersand is escaped before subsequent entities (no double-escape)", () => {
    // Order matters: replace & first, otherwise &lt; becomes &amp;lt;.
    expect(escapeHtml("&lt;")).toBe("&amp;lt;");
  });
});

describe("escapeAttr", () => {
  it("escapes the same characters as escapeHtml", () => {
    const all = `& < > " '`;
    expect(escapeAttr(all)).toBe("&amp; &lt; &gt; &quot; &#39;");
  });

  it("ALSO escapes backtick (the attribute-context escalation)", () => {
    expect(escapeAttr("a`b")).toBe("a&#96;b");
    // escapeHtml does NOT escape the backtick — that's the whole reason
    // we have two functions.
    expect(escapeHtml("a`b")).toBe("a`b");
  });

  it("neutralises an attribute-injection payload", () => {
    // Real-world attempt: escape out of an attribute via a stray quote
    // and inject an event handler.
    const payload = `" onmouseover="alert(1)`;
    const out = escapeAttr(payload);
    expect(out).not.toContain('"');
    expect(out).toContain("&quot;");
  });

  it("coerces null and undefined to empty string", () => {
    expect(escapeAttr(null)).toBe("");
    expect(escapeAttr(undefined)).toBe("");
  });
});
