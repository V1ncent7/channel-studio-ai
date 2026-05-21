import path from "node:path";
import type {RenderFormat} from "../types";

export const slugify = (value: string): string => {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "video";
};

export const publicDir = path.resolve("public");

export const getImageSize = (format: RenderFormat): "1536x1024" | "1024x1536" => {
  return format === "portrait" ? "1024x1536" : "1536x1024";
};
