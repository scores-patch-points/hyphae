// vault.mjs — local-only stable proxies. real value -> EMAIL_1 (same value, same proxy, forever in this vault); swapped back locally.
// The vault holds real values: mode 0600, never inside the outbox, never sent.
import fs from "node:fs"; import crypto from "node:crypto";
const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
export class Vault {
  constructor(file) { this.file = file; this.d = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { key: crypto.randomBytes(32).toString("hex"), byHash: {}, real: {}, count: {}, faces: {} };
    this.d.faces ||= {}; }
  norm(cls, v) { return (cls === "email" ? v.toLowerCase() : v).replace(/[\s\-().]/g, ""); }
  proxy(cls, value) {
    this.refresh();
    const h = crypto.createHmac("sha256", this.d.key).update(this.norm(cls, value)).digest("hex");
    if (this.d.byHash[h]) return this.d.byHash[h];
    return this.locked(() => { const h2 = crypto.createHmac("sha256", this.d.key).update(this.norm(cls, value)).digest("hex"); if (!this.d.byHash[h2]) { const n = (this.d.count[cls] = (this.d.count[cls] || 0) + 1); const p = `${cls.toUpperCase()}_${n}`; this.d.byHash[h2] = p; this.d.real[p] = value; this.save(); try { this.onNew && this.onNew(p, cls); } catch {} } return this.d.byHash[h2]; });
  }
  // LEARNED NAMES: every name ever sealed is remembered (whole, and by its distinctive parts) so the mechanical matcher can seal it anywhere, at any size, forever.
  learnedNames() { this.refresh(); const n = this.d.learned || { full: [], tok: [] }; return { full: new Set(n.full), tok: new Set(n.tok) }; }
  learnName(value, isCommon = () => false, { parts = true } = {}) {
    const rawv = value.trim(); if (/[\p{Ll}][\p{Lu}]/u.test(rawv.slice(1).replace(/\s+/g, " ")) && !/(?:Mc|Mac|O['’])[A-Z]/.test(rawv) && !/\s/.test(rawv)) return false; if (rawv.split(/\s+/).some((w) => w.length > 1 && w === w.toUpperCase() && /\p{L}/u.test(w))) return false;   // never learn from CamelCase or ALL-CAPS: a learned false positive would stick
    const full = value.trim().replace(/\s+/g, " ").toLowerCase(); if (full.length < 4 || /[0-9@/\\]/.test(full)) return false;
    const toks = parts ? full.split(/[\s-]+/).filter((t) => t.length >= 5 && /^[a-z'’]+$/.test(t) && !isCommon(t)) : [];
    this.refresh(); const L = (this.d.learned ||= { full: [], tok: [] }); if (L.full.includes(full) && toks.every((t) => L.tok.includes(t))) return false;
    return this.locked(() => { const M = (this.d.learned ||= { full: [], tok: [] }); let changed = false; if (!M.full.includes(full)) { M.full.push(full); changed = true; } for (const t of toks) if (!M.tok.includes(t)) { M.tok.push(t); changed = true; } if (changed) this.save(); return changed; });
  }
  // Face referents: no pixels stored, only landmark-geometry signatures (<=8 exemplars each). TYPED GAP (rule 13): FACE_TOL is hand-set, not measured.
  static FACE_TOL = Number(process.env.FACE_TOL || 0.12);
  face(sig) {
    const dist = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]));
    let best = null;
    for (const [id, f] of Object.entries(this.d.faces)) for (const s of f.sigs) { const d = dist(sig, s); if (!best || d < best.d) best = { id, d }; }
    if (best && best.d <= Vault.FACE_TOL) { const f = this.d.faces[best.id]; if (f.sigs.length < 8 && best.d > 0.02) { f.sigs.push(sig); this.save(); } return best.id; }
    const n = (this.d.count.face = (this.d.count.face || 0) + 1), id = `FACE_${n}`; this.d.faces[id] = { sigs: [sig], name: null }; this.save(); return id;
  }
  label(id) { return this.d.faces[id]?.name || id; }                       // the user's own pseudonym, if given
  name(id, nm) { if (!this.d.faces[id]) throw new Error("no such referent " + id); this.d.faces[id].name = nm; this.save(); }
  fingerprint(text) { return crypto.createHmac("sha256", this.d.key).update("fp\0" + text).digest("hex").slice(0, 12); }   // local-keyed: a changed withheld line changes its key, the value is not guessable
  restore(text) { this.refresh(); return text.replace(/\b[A-Z]+_\d+\b/g, (p) => this.d.real[p] ?? p); }   // unknown tokens are left alone, never guessed
  // Two processes (the gateway, the hook, a test) may share this file. Reload when it changed on disk; allocate+save under a lock; write atomically. Otherwise two values could get one alias.
  refresh() { try { const m = fs.statSync(this.file).mtimeMs; if (m !== this.mtime) { this.d = JSON.parse(fs.readFileSync(this.file, "utf8")); this.d.faces ||= {}; this.mtime = m; } } catch {} }
  locked(fn) { const lock = this.file + ".lock"; let fd = null; for (let i = 0; i < 200; i++) { try { fd = fs.openSync(lock, "wx"); break; } catch { try { if (Date.now() - fs.statSync(lock).mtimeMs > 3000) fs.unlinkSync(lock); } catch {} sleepSync(5); } } try { this.refresh(); return fn(); } finally { if (fd !== null) { fs.closeSync(fd); try { fs.unlinkSync(lock); } catch {} } } }
  save() { const tmp = this.file + "." + process.pid + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(this.d), { mode: 0o600 }); fs.renameSync(tmp, this.file); fs.chmodSync(this.file, 0o600); try { this.mtime = fs.statSync(this.file).mtimeMs; } catch {} }
}
