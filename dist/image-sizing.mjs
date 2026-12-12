import {dimensions} from './utils.mjs';

// Match the renderer's rounding and safety limits without allocating a canvas.
export function imageOutputPlan(region, dpi, maxEdge = 0) {
  if (!region || ![region.width, region.height, dpi].every(value => Number.isFinite(value) && value > 0)
    || !Number.isInteger(maxEdge) || maxEdge < 0 || maxEdge > 16384 || maxEdge > 0 && maxEdge < 64) {
    throw new Error('請選擇有效的清晰度與長邊上限（0，或 64 至 16,384 px）。');
  }
  let scale = dpi / 72;
  if (maxEdge) scale = Math.min(scale, maxEdge / Math.max(region.width, region.height));
  const width = Math.ceil(Math.min(maxEdge || Infinity, region.width * scale));
  const height = Math.ceil(Math.min(maxEdge || Infinity, region.height * scale));
  const actualDpi = Math.max(1, Math.round(scale * 72));
  try {
    dimensions(width, height);
    return {width, height, dpi: actualDpi, safe: true, message: `${width.toLocaleString()} × ${height.toLocaleString()} px · ${actualDpi} DPI`};
  } catch (error) {
    return {width, height, dpi: actualDpi, safe: false,
      message: `${width.toLocaleString()} × ${height.toLocaleString()} px 超過安全尺寸上限。請縮小框選範圍，或設定長邊上限後重試。`};
  }
}
