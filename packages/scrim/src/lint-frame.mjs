#!/usr/bin/env node
import { need, piiSpec } from "./need.mjs"; import { encodedSpans } from "./decode.mjs"; import { ARTIFICIAL_WHEN_JOINED as ARTIFICIAL } from "./sanitize.mjs"; import { levelSpans, levelNow } from "./level.mjs";
// lint-frame.mjs <in.png> <out.png> --vault V.json  — OCR -> PII -> proxy text painted over each hit. JSON report on stdout (no real values).
import { execFileSync } from "node:child_process"; import fs from "node:fs"; import path from "node:path"; import os from "node:os"; import crypto from "node:crypto";
import { Vault } from "./vault.mjs";
const { detectPII, resolve } = await import(piiSpec());
const a = process.argv.slice(2); const vi = a.indexOf("--vault"); const vault = new Vault(a.splice(vi, 2)[1]); const [inp, out] = a;
const tsv = execFileSync("tesseract", [inp, "-", "--psm", "11", "tsv"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const rows = tsv.split("\n").slice(1).map((l) => l.split("\t")).filter((c) => c.length >= 12 && c[11].trim() && +c[10] >= 0);
// regex-ok: the [@._\-/:+] tests below match punctuation FORMAT, not language
const build = (sep) => { let t = "", W = [], prev = null, prevWord = "";
  for (const c of rows) { const k = c[2] + "." + c[3] + "." + c[4]; if (prev !== null) t += k === prev ? (sep === "alnum" ? (/^[A-Za-z0-9+/=_-]{6,}$/.test(prevWord) && /^[A-Za-z0-9+/=_-]{6,}$/.test(c[11]) ? "" : " ") : sep === "punct" ? (/[@._\-/:+]$/.test(t) || /^[@._\-/:+]/.test(c[11]) ? "" : " ") : sep) : "\n"; W.push({ s: t.length, e: t.length + c[11].length, line: k, x: +c[6], y: +c[7], w: +c[8], h: +c[9] }); t += c[11]; prevWord = c[11]; prev = k; }
  return { t, W }; };
// OCR splits "a.b@c.com" into words; a space join hides it from the detectors. Detect on a spaced AND a tight join and take the union (no gap threshold to guess).
const labels = [], classes = {}; let W = null;
for (const sep of [" ", "punct", "alnum", ""]) {
  const B = build(sep); W ||= B.W;
  for (const sp of resolve([...detectPII(B.t).filter((s) => sep === " " || !ARTIFICIAL.has(s.cls)), ...levelSpans(B.t, levelNow()), ...(sep !== "" ? encodedSpans(B.t, (t) => resolve(detectPII(t)).length > 0, levelNow(), { frame: true }) : [])].sort((a, b) => a.start - b.start || b.end - a.end))) {
    const p = vault.proxy(sp.cls, B.t.slice(sp.start, sp.end).replace(/\n/g, " ")); classes[p] = 1;
    const byLine = {}; for (const w of B.W) if (w.s < sp.end && w.e > sp.start) (byLine[w.line] ||= []).push(w);
    for (const ws of Object.values(byLine)) { const x = Math.min(...ws.map((w) => w.x)), y = Math.min(...ws.map((w) => w.y)); labels.push({ p, x: x - 3, y: y - 3, w: Math.max(...ws.map((w) => w.x + w.w)) - x + 6, h: Math.max(...ws.map((w) => w.y + w.h)) - y + 6 }); }
  }
}
// faces (on-device Apple Vision) and image regions (screen reader). Fail CLOSED: any detector error throws and nothing is written.
const FACES = JSON.parse(execFileSync((process.env.SCRIM_FACES || (process.env.SCRIM_PY && process.env.SCRIM_FACE_MODEL ? new URL("./faces-mp", import.meta.url).pathname : new URL("./faces", import.meta.url).pathname)), [inp], { encoding: "utf8" }));
const { lookAtScreen } = await import(need("SCRIM_LOOK"));
const look = await lookAtScreen(inp, { force: true, thorough: false, persist: false });
if (!look.screen) throw new Error(`frame not readable as a screen (${look.reason || "?"}${look.detail ? ": " + look.detail : ""}): refusing to send`);
const { photoRegions } = await import("./photo-regions.mjs");
const overlap = (a, b) => a[0] < b[0] + b[2] && a[0] + a[2] > b[0] && a[1] < b[1] + b[3] && a[1] + a[3] > b[1];
const r1 = look.sidecar.elements.filter((e) => e.type === "image" && e.region[2] >= 48 && e.region[3] >= 48).map((e) => e.region);
const r2 = photoRegions(inp, W);
const regions = [...r1, ...r2.filter((b) => !r1.some((a) => overlap(a, b)))];   // union of both detectors
const inside = (b, r) => b[0] + b[2] / 2 >= r[0] && b[0] + b[2] / 2 <= r[0] + r[2] && b[1] + b[3] / 2 >= r[1] && b[1] + b[3] / 2 <= r[1] + r[3];
const dir = (f) => (Math.abs(f.yaw) < 0.25 ? "facing front" : f.yaw > 0 ? "turned right" : "turned left");
const tile = [], faceIds = [];
const fl = FACES.map((f) => { const id = vault.face(f.sig); faceIds.push(id); return { id, box: f.box, note: dir(f) }; });
regions.forEach((r, i) => { const ids = fl.filter((f) => inside(f.box, r)).map((f) => vault.label(f.id)); tile.push({ t: `IMAGE_${i + 1}${ids.length ? " · " + ids.join(", ") : ""}`, x: r[0], y: r[1], w: r[2], h: r[3] }); });
for (const f of fl) if (!regions.some((r) => inside(f.box, r))) tile.push({ t: `${vault.label(f.id)} · ${f.note}`, x: f.box[0] - 4, y: f.box[1] - 4, w: f.box[2] + 8, h: f.box[3] + 8 });
if (process.env.SCRIM_FOLD_SESSION) {   // FOLD MODE: no pixels ever; send only what changed, already proxied. Split-word PII hides from line detectors, so a line whose tight join looks sensitive is withheld whole.
  const { sanitizePrompt } = await import("./sanitize.mjs"); const { spansOf, step, render } = await import("./fold.mjs"); const { home } = await import("./config.mjs");
  const items = [], els = look.sidecar.elements.filter((e) => e.text);
  const lineOf = {}; for (const w of W) (lineOf[w.line] ||= []).push(w);   // OCR LINES are the span unit: a one-line edit is one span, not a whole paragraph
  const rows2 = rows; let wi = 0; const text = {}; for (const c of rows2) { const k = c[2] + "." + c[3] + "." + c[4]; (text[k] ||= []).push(c[11]); }
  for (const [k, ws] of Object.entries(lineOf)) { const t = text[k].join(" ").trim(); if (!t) continue; const tp = text[k].reduce((a, w) => (a === "" ? w : /[@._\-/:+]$/.test(a) || /^[@._\-/:+]/.test(w) ? a + w : a + " " + w), "");
    const x = Math.min(...ws.map((w) => w.x)), y = Math.min(...ws.map((w) => w.y)), cx = x + (Math.max(...ws.map((w) => w.x + w.w)) - x) / 2, cy = y + Math.max(...ws.map((w) => w.h)) / 2;
    const el = els.filter((e) => cx >= e.region[0] && cx <= e.region[0] + e.region[2] && cy >= e.region[1] && cy <= e.region[1] + e.region[3]).sort((p, q) => p.region[2] * p.region[3] - q.region[2] * q.region[3])[0];
    const a = (await sanitizePrompt(t, vault, levelNow(), { ner: false })).sent, tight = (await sanitizePrompt(t.replace(/\s+/g, ""), vault, levelNow(), { ner: false })).spans.filter((s) => !ARTIFICIAL.has(s.cls)).length;
    const tightP = (await sanitizePrompt(tp, vault, levelNow(), { ner: false })).spans.filter((s) => !ARTIFICIAL.has(s.cls)).length, withheld = (tight || tightP) && a === t; items.push({ role: el?.role || "text", text: withheld ? "[line withheld: possible split personal value]" : a, salt: withheld ? vault.fingerprint(t) : "", y, x }); }
  for (const r of regions) items.push({ role: "image", text: "[image region withheld]", y: r[1], x: r[0] });
  for (const f of fl) items.push({ role: "face", text: `[${vault.label(f.id)} ${f.note}]`, y: f.box[1], x: f.box[0] });
  const r = step(home(), process.env.SCRIM_FOLD_SESSION, spansOf(items), { reset: !!process.env.SCRIM_FOLD_RESET });
  fs.writeFileSync(out + ".reading.txt", render(r));
  console.log(JSON.stringify({ at: new Date().toISOString(), mode: "fold", words: W.length, redacted: labels.length, faces: faceIds, image_regions: regions.length, proxies: Object.keys(classes), fold: { seq: r.seq, added: r.added.length, removed: r.removed.length, kept: r.kept } })); process.exit(0);
}
if (regions.length || FACES.length || (levelNow() >= 3 && W.length)) {   // a picture or a face is on screen: NO pixels leave. Send the reading, PII-linted with the same proxies.
  const rd = look.text; let o = "", j = 0; for (const sp of resolve(detectPII(rd))) { o += rd.slice(j, sp.start) + vault.proxy(sp.cls, rd.slice(sp.start, sp.end)); j = sp.end; } o += rd.slice(j);
  const fr = fl.map((f) => vault.label(f.id)); fs.writeFileSync(out + ".reading.txt", o + `\n[${regions.length} image region(s) and ${FACES.length} face(s) withheld${fr.length ? ": " + fr.join(", ") : ""}]\n`);
  console.log(JSON.stringify({ at: new Date().toISOString(), mode: "text-only", words: W.length, redacted: labels.length, faces: faceIds, image_regions: regions.length, proxies: Object.keys(classes) })); process.exit(0);
}
const dims = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", inp], { encoding: "utf8" }).trim().split(",").map(Number);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "lint-")); const html = path.join(tmp, "f.html");
fs.writeFileSync(html, `<body style="margin:0"><div style="position:relative;width:${dims[0]}px;height:${dims[1]}px"><img src="file://${path.resolve(inp)}" style="position:absolute;left:0;top:0">${tile.map((l) => `<div style="position:absolute;left:${l.x}px;top:${l.y}px;width:${l.w}px;height:${l.h}px;background:#c9d6ff;border:2px solid #223;box-sizing:border-box;font:bold 16px monospace;display:flex;align-items:center;justify-content:center;text-align:center;color:#000">${l.t}</div>`).join("")}${labels.map((l) => `<div style="position:absolute;left:${l.x}px;top:${l.y}px;width:${l.w}px;height:${l.h}px;background:#fff7c2;border:1px solid #333;box-sizing:border-box;font:bold ${Math.max(9, Math.min(l.h - 6, 22))}px monospace;line-height:${l.h - 2}px;overflow:hidden;white-space:nowrap;color:#000">${l.p}</div>`).join("")}</div></body>`);
// the renderer can flake when the display sleeps: retry, then fail closed
for (let k = 0; ; k++) { try { execFileSync((process.env.SCRIM_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"), ["--headless=new", "--disable-gpu", "--hide-scrollbars", `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), "scrim-p-"))}`, "--allow-file-access-from-files", `--window-size=${dims[0]},${dims[1]}`, `--screenshot=${path.resolve(out)}`, "file://" + html], { stdio: "ignore" }); break; } catch (e) { if (k >= 3) throw e; } }
fs.rmSync(tmp, { recursive: true });
console.log(JSON.stringify({ at: new Date().toISOString(), mode: "frame", words: W.length, redacted: labels.length, faces: faceIds, image_regions: regions.length, proxies: Object.keys(classes) }));
