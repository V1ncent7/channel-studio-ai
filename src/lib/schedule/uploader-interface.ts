/**
 * Uploader contract — shared interface between the Phase A (semi-auto,
 * human-in-the-loop) and Phase B (fully automated via Task 5 login
 * persistence) uploaders.
 *
 * The schedule runner calls `uploader.upload(bundle)` without knowing
 * which implementation is wired. Phase A returns a "needs-human" result
 * and opens a Finder window + prints paste-ready text. Phase B will
 * actually drive a headless browser.
 */
import {spawn} from "node:child_process";
import {readFileSync, existsSync} from "node:fs";
import path from "node:path";

export type UploadKind = "manual-assist" | "automated";

export interface UploadRequest {
  bundleDir: string;
  /** optional overrides; if missing, read from manifest.json */
  displayTitle?: string;
  fullTitle?: string;
  description?: string;
  hashtags?: string[];
}

export interface UploadResult {
  kind: UploadKind;
  success: boolean;
  /** set by Phase B; in Phase A the human fills this after manual publish */
  feedId?: string;
  /** set by Phase B; in Phase A the human fills this after manual publish */
  wechatTitle?: string;
  /** human-readable message */
  message: string;
  /** guide shown to the operator (Phase A) or logs captured (Phase B) */
  guide?: string;
}

export interface Uploader {
  readonly kind: UploadKind;
  upload(req: UploadRequest): Promise<UploadResult>;
}

// ── Manifest loader ────────────────────────────────────────────

interface BundleManifest {
  publish?: {
    displayTitle?: string;
    fullTitle?: string;
    description?: string;
    hashtags?: string[];
  };
  files?: {
    video?: string | null;
    coverPrimary?: string | null;
    coverAlt?: string[];
  };
}

const readManifest = (bundleDir: string): BundleManifest | null => {
  const p = path.join(bundleDir, "manifest.json");
  if (!existsSync(p)) return null;
  try {
    return JSON.parse(readFileSync(p, "utf8")) as BundleManifest;
  } catch {
    return null;
  }
};

// ── Phase A: manual-assist uploader ────────────────────────────

const openFinder = (dir: string): void => {
  if (process.platform !== "darwin") return;
  try {
    spawn("open", [dir], {detached: true, stdio: "ignore"}).unref();
  } catch {
    // opening Finder is a convenience; failing is fine.
  }
};

export const createManualAssistUploader = (): Uploader => ({
  kind: "manual-assist",
  async upload(req: UploadRequest): Promise<UploadResult> {
    const manifest = readManifest(req.bundleDir);
    const displayTitle = req.displayTitle ?? manifest?.publish?.displayTitle ?? "";
    const fullTitle = req.fullTitle ?? manifest?.publish?.fullTitle ?? "";
    const description = req.description ?? manifest?.publish?.description ?? "";
    const hashtags = req.hashtags ?? manifest?.publish?.hashtags ?? [];

    const guide = [
      "── 半自动上传指引 ──────────────────────────",
      `1. 已在 Finder 打开: ${req.bundleDir}`,
      `2. 视频号后台 → 新建视频 → 上传 video.mp4`,
      `3. 自定义封面 → 选择 cover.png（备用: cover-alt-*.png）`,
      `4. 标题粘贴:`,
      `      ${fullTitle}`,
      `5. 简介粘贴:`,
      `      ${description}`,
      `6. 话题标签: ${hashtags.join(" ") || "（无）"}`,
      `7. 发布后，运行 \`npm run schedule:publish -- --id <entryId> --feed-id <feedId>\``,
      "─────────────────────────────────────────────",
    ].join("\n");

    openFinder(req.bundleDir);

    return {
      kind: "manual-assist",
      success: true,
      message: "已打开发布包 Finder 窗口，按指引手动上传。发布后请回填 feedId。",
      guide,
    };
  },
});

// ── Phase B: automated uploader (Task 5) ───────────────────────

export const createAutomatedUploader = (): Uploader => ({
  kind: "automated",
  async upload(req: UploadRequest): Promise<UploadResult> {
    const manifest = readManifest(req.bundleDir);
    const displayTitle = req.displayTitle ?? manifest?.publish?.displayTitle ?? "";
    const fullTitle = req.fullTitle ?? manifest?.publish?.fullTitle ?? "";
    const description = req.description ?? manifest?.publish?.description ?? "";
    const hashtags = req.hashtags ?? manifest?.publish?.hashtags ?? [];

    const videoFile = manifest?.files?.video ?? "video.mp4";
    const coverFile = manifest?.files?.coverPrimary ?? "cover.png";
    const videoPath = path.join(req.bundleDir, videoFile);
    const coverPath = path.join(req.bundleDir, coverFile);

    if (!existsSync(videoPath)) {
      return {
        kind: "automated",
        success: false,
        message: `video not found: ${videoPath}`,
      };
    }

    // Lazy-load playwright driver only when needed (keeps CLI imports light).
    const {driveUpload} = await import("../wechat/upload-driver");
    const result = await driveUpload(
      {videoPath, coverPath, displayTitle, fullTitle, description, hashtags},
      {
        autoSubmit: process.env.WECHAT_AUTO_SUBMIT === "true",
      }
    );

    if (!result.success) {
      return {kind: "automated", success: false, message: result.error ?? "upload failed", guide: result.log.join("\n")};
    }
    if (!result.submitted) {
      // Form was pre-filled; operator must click 发布 themselves.
      return {
        kind: "automated",
        success: true,
        message: "表单已自动填写，请人工点击 “发布” 按钮。发布后运行 schedule:publish 回填 feedId。",
        guide: result.log.join("\n"),
      };
    }
    return {
      kind: "automated",
      success: true,
      feedId: result.feedId ?? undefined,
      message: "自动发布完成",
      guide: result.log.join("\n"),
    };
  },
});

/**
 * Resolve the uploader based on env:
 *   WECHAT_AUTO_UPLOAD=true → Phase B (will throw until implemented)
 *   else                    → Phase A (manual-assist)
 */
export const resolveUploader = (): Uploader =>
  process.env.WECHAT_AUTO_UPLOAD === "true"
    ? createAutomatedUploader()
    : createManualAssistUploader();
