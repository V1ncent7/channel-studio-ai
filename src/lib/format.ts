import type {RenderFormat} from "../types";

export const getFormatDimensions = (format: RenderFormat): {width: number; height: number} => {
  return format === "portrait"
    ? {width: 1080, height: 1920}
    : {width: 1920, height: 1080};
};
