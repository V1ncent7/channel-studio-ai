/**
 * @vitest-environment happy-dom
 *
 * AssetsTab — final video / cover fallback + scenes grid.
 */

import {beforeEach, describe, expect, it} from "vitest";

import {AssetsTab, type AssetsTabModel} from "../AssetsTab";

let host: HTMLElement;

const baseModel = (over: Partial<AssetsTabModel> = {}): AssetsTabModel => ({
  finalVideoUrl: null,
  finalCoverUrl: null,
  bundleDirHref: null,
  scenes: [],
  ...over
});

beforeEach(() => {
  host = document.createElement("div");
});

describe("AssetsTab — final video missing", () => {
  it("renders the 尚未渲染 fallback when finalVideoUrl is null", () => {
    new AssetsTab(host, {model: baseModel()});
    expect(host.querySelector(".assets-tab__missing")?.textContent).toContain(
      "尚未渲染"
    );
  });
});

describe("AssetsTab — final video present", () => {
  it("renders the video link with target=_blank", () => {
    new AssetsTab(host, {
      model: baseModel({finalVideoUrl: "/files/out/final.mp4"})
    });
    const link = host.querySelector<HTMLAnchorElement>(".assets-tab__final-link");
    expect(link).not.toBeNull();
    expect(link?.getAttribute("href")).toBe("/files/out/final.mp4");
    expect(link?.getAttribute("target")).toBe("_blank");
  });
});

describe("AssetsTab — scenes grid", () => {
  it("renders one card per scene with file + tts duration", () => {
    new AssetsTab(host, {
      model: baseModel({
        scenes: [
          {
            id: "scene-1",
            index: 1,
            imageUrl: "/files/out/img/1.png",
            imageName: "scene-1.png",
            ttsDurationSeconds: 3.4
          },
          {
            id: "scene-2",
            index: 2,
            imageUrl: null,
            imageName: null,
            ttsDurationSeconds: null
          }
        ]
      })
    });
    const cards = host.querySelectorAll<HTMLElement>(".assets-tab__scene");
    expect(cards).toHaveLength(2);
    expect(cards[0]?.querySelector(".assets-tab__scene-file")?.textContent).toBe(
      "scene-1.png"
    );
    expect(cards[0]?.querySelector(".assets-tab__scene-dur")?.textContent).toContain(
      "3.4s"
    );
    expect(cards[1]?.querySelector(".assets-tab__thumb--empty")).not.toBeNull();
  });
});

describe("AssetsTab — bundle directory link", () => {
  it("shows 打开本地目录 link when bundleDirHref is set", () => {
    new AssetsTab(host, {
      model: baseModel({bundleDirHref: "/files/out/run-001"})
    });
    const a = host.querySelector<HTMLAnchorElement>(".assets-tab__bundle-link");
    expect(a).not.toBeNull();
    expect(a?.getAttribute("href")).toBe("/files/out/run-001");
  });

  it("hides the bundle link when bundleDirHref is null", () => {
    new AssetsTab(host, {model: baseModel()});
    expect(host.querySelector(".assets-tab__bundle-link")).toBeNull();
  });
});
