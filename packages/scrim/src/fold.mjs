// fold.mjs — send what CHANGED on screen, not the screen. Pattern ported from the-fold frontier (surf: hashed spans; fold: stop by difference; write-back: unchanged costs nothing).
// A span is a text element of the screen reading, ALREADY proxied (so a stable proxy hashes the same every frame). Its key = sha256(role, previous span's key, text):
// position is NOT in the key (scroll/move costs 0), but the span before it is (the same "Delete" in a different dialog is a new span). Sessions are local, 0600.
import fs from "node:fs"; import path from "node:path"; import crypto from "node:crypto";
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 12);
export function spansOf(items) {   // items: [{role, text, y, x}] -> spans in reading order. key = role + the PREVIOUS span's text + this text + occurrence number (so duplicates stay distinct)
  const ord = [...items].sort((a, b) => a.y - b.y || a.x - b.x), seen = new Map(); let prevText = "";
  return ord.map((e) => { const base = `${e.role}\0${prevText}\0${e.text}\0${e.salt || ""}`, n = (seen.get(base) || 0) + 1; seen.set(base, n); prevText = e.text; return { key: sha(base + "\0" + n), role: e.role, text: e.text }; });
}
export function diff(prevKeys, spans) {
  const cur = new Set(spans.map((s) => s.key));
  return { added: spans.filter((s) => !prevKeys.has(s.key)), removed: [...prevKeys.entries()].filter(([k]) => !cur.has(k)).map(([key, v]) => ({ key, ...v })), kept: spans.filter((s) => prevKeys.has(s.key)).length };
}
const file = (home, session) => path.join(home, "fold", session.replace(/[^\w.-]/g, "_") + ".json");
export function load(home, session) { try { return JSON.parse(fs.readFileSync(file(home, session), "utf8")); } catch { return { seq: 0, keys: {} }; } }
export function step(home, session, spans, { reset = false } = {}) {
  const st = reset ? { seq: 0, keys: {} } : load(home, session), base = st.seq, prev = new Map(Object.entries(st.keys));
  const d = diff(prev, spans), keys = {}; for (const s of spans) keys[s.key] = { role: s.role, text: s.text.slice(0, 80) };
  fs.mkdirSync(path.dirname(file(home, session)), { recursive: true, mode: 0o700 }); fs.writeFileSync(file(home, session), JSON.stringify({ seq: base + 1, keys }), { mode: 0o600 });
  return { seq: base + 1, base, ...d, total: spans.length };
}
export function render(r) {
  const L = r.base === 0 ? [`SCREEN FOLD #${r.seq}: full screen (${r.total} text lines). Later messages carry only changes; "FOLD #n (since #m)" means you must hold #m, else ask for a reset.`]
    : [`FOLD #${r.seq} (since #${r.base}): ${r.kept}/${r.total} unchanged`];
  if (r.added.length) { if (r.base) L.push("ADDED/CHANGED:"); for (const s of r.added) L.push(`  + [${s.key}] ${s.role}: ${s.text}`); }
  if (r.removed.length) { L.push("GONE:"); for (const s of r.removed) L.push(`  - [${s.key}] ${s.role}: ${s.text}`); }
  if (r.base && !r.added.length && !r.removed.length) L.push("No text changed.");
  return L.join("\n") + "\n";
}
// Replaying deltas must rebuild the screen exactly: apply(state, r) -> state.
export function apply(state, r) { const m = new Map(state); for (const s of r.removed) m.delete(s.key); for (const s of r.added) m.set(s.key, { role: s.role, text: s.text.slice(0, 80) }); return m; }
