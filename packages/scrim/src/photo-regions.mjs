// photo-regions.mjs — second, independent picture detector. Cells outside OCR text that are colour-rich AND textured, grouped into regions.
// TYPED GAP (rule 13): CELL, RICH, SD, MIN_CELLS are hand-set, not measured against a null. A picture that is wholly flat or pale is not seen.
import { execFileSync } from "node:child_process";
export const SET = { CELL: 16, RICH: 24, SD: 12, MIN_CELLS: 9, SMOOTH_COLOURS: 40, SMOOTH_SD: 1.5 };   // SMOOTH_*: continuous-tone cells (skies, blurred photos) that carry many exact colours but no sharp texture
export function photoRegions(inp, words) {
  const [w, h] = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", inp], { encoding: "utf8" }).trim().split(",").map(Number);
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", inp, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: w * h * 3 + 1e6 });
  const C = SET.CELL, gx = Math.ceil(w / C), gy = Math.ceil(h / C), hit = new Uint8Array(gx * gy);
  const inText = (cx, cy) => words.some((b) => b.x < (cx + 1) * C && b.x + b.w > cx * C && b.y < (cy + 1) * C && b.y + b.h > cy * C);
  for (let cy = 0; cy < gy; cy++) for (let cx = 0; cx < gx; cx++) {
    if (inText(cx, cy)) continue;
    const seen = new Set(), exact = new Set(); let n = 0, s = 0, s2 = 0;
    for (let y = cy * C; y < Math.min(h, (cy + 1) * C); y++) for (let x = cx * C; x < Math.min(w, (cx + 1) * C); x++) {
      const i = (y * w + x) * 3, r = raw[i], g = raw[i + 1], b = raw[i + 2], L = 0.299 * r + 0.587 * g + 0.114 * b;
      seen.add((r >> 4) << 8 | (g >> 4) << 4 | b >> 4); exact.add(r << 16 | g << 8 | b); n++; s += L; s2 += L * L;
    }
    const sd = Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2)); if ((seen.size >= SET.RICH && sd >= SET.SD) || (exact.size >= SET.SMOOTH_COLOURS && sd >= SET.SMOOTH_SD)) hit[cy * gx + cx] = 1;
  }
  const lab = new Int32Array(gx * gy), out = []; let id = 0;
  for (let i = 0; i < hit.length; i++) if (hit[i] && !lab[i]) {
    id++; const st = [i]; lab[i] = id; let n = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    while (st.length) { const k = st.pop(), x = k % gx, y = (k / gx) | 0; n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= gx || ny >= gy) continue; const j = ny * gx + nx; if (hit[j] && !lab[j]) { lab[j] = id; st.push(j); } } }
    if (n >= SET.MIN_CELLS) out.push([x0 * C, y0 * C, Math.min(w, (x1 + 1) * C) - x0 * C, Math.min(h, (y1 + 1) * C) - y0 * C]);
  }
  return out;
}
