/**
 * Tests for `decodeDrawerHash` / `encodeDrawerHash` (AMENDMENTS R4).
 *
 * The R4 contract is "validate, return null on any malformed input —
 * never throw, never let a malformed id reach the renderer". These
 * tests pin that contract.
 */

import {describe, expect, it} from "vitest";

import {decodeDrawerHash, encodeDrawerHash} from "../url-hash";

describe("decodeDrawerHash", () => {
  it("parses a well-formed hash", () => {
    expect(decodeDrawerHash("#drawer=entry/abc-123_xyz&tab=overview")).toEqual({
      entryId: "abc-123_xyz",
      tab: "overview"
    });
  });

  it("accepts the bare form without leading hash", () => {
    expect(decodeDrawerHash("drawer=entry/abc&tab=compliance")).toEqual({
      entryId: "abc",
      tab: "compliance"
    });
  });

  it("returns null for empty input", () => {
    expect(decodeDrawerHash("")).toBeNull();
  });

  it("returns null for an unrelated hash", () => {
    expect(decodeDrawerHash("#section=foo")).toBeNull();
    expect(decodeDrawerHash("#")).toBeNull();
  });

  it("rejects an entryId containing forbidden characters (XSS)", () => {
    // R4 R3 cross-link: even if escapeHtml would catch the string later,
    // we never want it inside the store / typed schema in the first place.
    const malicious = "#drawer=entry/" + encodeURIComponent("<script>") + "&tab=overview";
    expect(decodeDrawerHash(malicious)).toBeNull();
  });

  it("rejects an entryId longer than 64 characters", () => {
    const long = "a".repeat(65);
    expect(decodeDrawerHash(`#drawer=entry/${long}&tab=overview`)).toBeNull();
  });

  it("accepts an entryId of exactly 64 characters (boundary)", () => {
    const exactly64 = "a".repeat(64);
    expect(decodeDrawerHash(`#drawer=entry/${exactly64}&tab=overview`)).toEqual({
      entryId: exactly64,
      tab: "overview"
    });
  });

  it("rejects an unknown tab", () => {
    expect(decodeDrawerHash("#drawer=entry/abc&tab=settings")).toBeNull();
  });

  it("rejects an entryId with a slash (would break the matcher)", () => {
    expect(decodeDrawerHash("#drawer=entry/abc/def&tab=overview")).toBeNull();
  });

  it("rejects malformed percent-encoding without throwing", () => {
    // %ZZ is not valid percent-encoding — decodeURIComponent throws.
    // Our codec must catch and return null.
    expect(() => decodeDrawerHash("#drawer=entry/%ZZ&tab=overview")).not.toThrow();
    expect(decodeDrawerHash("#drawer=entry/%ZZ&tab=overview")).toBeNull();
  });
});

describe("encodeDrawerHash", () => {
  it("encodes a valid DrawerHash", () => {
    expect(encodeDrawerHash({entryId: "abc-123", tab: "publish"})).toBe(
      "#drawer=entry/abc-123&tab=publish"
    );
  });

  it("returns empty string for null", () => {
    expect(encodeDrawerHash(null)).toBe("");
  });

  it("throws on invalid entryId rather than emit garbage", () => {
    expect(() => encodeDrawerHash({entryId: "<script>", tab: "overview"})).toThrow();
  });
});

describe("round-trip", () => {
  it("decode∘encode is identity for valid hashes", () => {
    const cases = [
      {entryId: "abc", tab: "overview" as const},
      {entryId: "Long_Id_With-Mixed_Case-123", tab: "compliance" as const},
      {entryId: "x".repeat(64), tab: "trace" as const},
      {entryId: "a", tab: "publish" as const}
    ];
    for (const original of cases) {
      const encoded = encodeDrawerHash(original);
      const decoded = decodeDrawerHash(encoded);
      expect(decoded).toEqual(original);
    }
  });
});
