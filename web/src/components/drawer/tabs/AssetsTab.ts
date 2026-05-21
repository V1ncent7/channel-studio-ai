/**
 * AssetsTab — scene thumbnails wall + "我的视频" final-cut card.
 *
 * Spec: docs/UIUX-SPEC-channel-studio.md §4.5 ("资产" tab).
 *
 * Inputs ARE flexible because the underlying result shape differs by
 * pipeline stage. The parent passes a normalised `AssetsTabModel` and
 * we don't try to derive anything from `job.result` here — that mapping
 * lives in the parent's drawer host (single source of truth).
 */

import {Component} from "../../../lib/component";
import {escapeAttr, escapeHtml} from "../../../lib/escape";

export interface AssetSceneItem {
  /** Stable id for keying — typically `scene-<index>`. */
  id: string;
  /** 1-based scene index, used as the visible heading. */
  index: number;
  /** Browser-accessible URL — typically `/files/...` via ui-server. */
  imageUrl: string | null;
  /** Short filename for the small mono caption. */
  imageName: string | null;
  /** Total TTS duration in seconds (rounded to 1 decimal). */
  ttsDurationSeconds: number | null;
}

export interface AssetsTabModel {
  /** Final-cut mp4 URL or null when no render exists yet. */
  finalVideoUrl: string | null;
  /** Cover PNG URL or null. */
  finalCoverUrl: string | null;
  /** "/files/<bundleDir>" — used by the "open folder" anchor. */
  bundleDirHref: string | null;
  /** Per-scene assets. */
  scenes: ReadonlyArray<AssetSceneItem>;
}

export interface AssetsTabProps {
  model: AssetsTabModel;
}

export class AssetsTab extends Component<AssetsTabProps> {
  render(): void {
    const {model} = this.props;

    const finalSection = this.renderFinal(model);
    const scenesSection = this.renderScenes(model.scenes);

    this.el.innerHTML = `<div class="assets-tab">
      ${finalSection}
      ${scenesSection}
    </div>`;
  }

  private renderFinal(model: AssetsTabModel): string {
    const hasVideo = typeof model.finalVideoUrl === "string" && model.finalVideoUrl.length > 0;
    const hasCover = typeof model.finalCoverUrl === "string" && model.finalCoverUrl.length > 0;

    const videoHtml = hasVideo
      ? `<a class="assets-tab__final-link"
            href="${escapeAttr(model.finalVideoUrl!)}"
            target="_blank"
            rel="noopener">查看成片 mp4 →</a>`
      : `<span class="assets-tab__missing">尚未渲染</span>`;

    const coverHtml = hasCover
      ? `<img class="assets-tab__final-cover"
              src="${escapeAttr(model.finalCoverUrl!)}"
              alt="封面" loading="lazy">`
      : `<div class="assets-tab__cover-empty">封面尚未生成</div>`;

    const bundleLink = model.bundleDirHref
      ? `<a class="assets-tab__bundle-link"
            href="${escapeAttr(model.bundleDirHref)}"
            target="_blank"
            rel="noopener">打开本地目录 →</a>`
      : "";

    return `<section class="assets-tab__final" aria-label="成片">
      <header class="assets-tab__final-head">
        <h3 class="assets-tab__section-title">我的视频</h3>
        ${bundleLink}
      </header>
      <div class="assets-tab__final-body">
        ${coverHtml}
        <div class="assets-tab__final-meta">${videoHtml}</div>
      </div>
    </section>`;
  }

  private renderScenes(scenes: ReadonlyArray<AssetSceneItem>): string {
    if (scenes.length === 0) {
      return `<section class="assets-tab__scenes">
        <h3 class="assets-tab__section-title">场景资产</h3>
        <p class="assets-tab__missing">场景资产尚未生成</p>
      </section>`;
    }
    const items = scenes
      .map((s) => {
        const img = s.imageUrl
          ? `<img class="assets-tab__thumb"
                  src="${escapeAttr(s.imageUrl)}"
                  alt="场景 ${s.index}" loading="lazy">`
          : `<div class="assets-tab__thumb assets-tab__thumb--empty">无图</div>`;
        const dur =
          s.ttsDurationSeconds != null
            ? `${s.ttsDurationSeconds.toFixed(1)}s`
            : "—";
        return `<li class="assets-tab__scene" data-scene-id="${escapeAttr(s.id)}">
          ${img}
          <div class="assets-tab__scene-meta">
            <span class="assets-tab__scene-index">场景 ${s.index}</span>
            <span class="assets-tab__scene-file">${escapeHtml(
              s.imageName ?? "—"
            )}</span>
            <span class="assets-tab__scene-dur">TTS ${escapeHtml(dur)}</span>
          </div>
        </li>`;
      })
      .join("");

    return `<section class="assets-tab__scenes" aria-label="场景资产">
      <h3 class="assets-tab__section-title">场景资产</h3>
      <ul class="assets-tab__grid">${items}</ul>
    </section>`;
  }
}
