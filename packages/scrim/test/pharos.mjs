// pharos.mjs — scrim's door onto the shared log. Temporary folder only. Needs PHAROS_LIB (path to pharos lib/pharos.mjs, handed in).
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import crypto from "node:crypto";
const LIB = process.env.PHAROS_LIB; if (!LIB) { console.error("scrim: PHAROS_LIB must point to the pharos lib/pharos.mjs"); process.exit(64); }
const T = fs.mkdtempSync(path.join(os.tmpdir(), "scrim-ph-")); process.env.SCRIM_HOME = path.join(T, "home"); process.env.PHAROS = path.join(T, "log"); fs.mkdirSync(process.env.SCRIM_HOME, { recursive: true });
const { openDoor, gatedRead, KINDS } = await import("../src/pharos.mjs");
let bad = 0; const ok = (n, c, x = "") => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (x ? "  " + x : "")); };
let d = await openDoor(); ok("no pointer -> door OFF, says why, writes nothing", !d.on && /no pharos pointer/.test(d.why) && !fs.existsSync(process.env.PHAROS));
try { await gatedRead(d, { addr: "text:x", body: () => ({}) }, async () => 1); ok("a read with the door off is REFUSED (a read that cannot be written does not happen)", false); } catch (e) { ok("a read with the door off is REFUSED (a read that cannot be written does not happen)", e.code === "PHAROS_OFF"); }
const sha = crypto.createHash("sha256").update(fs.readFileSync(LIB)).digest("hex"); fs.writeFileSync(path.join(process.env.SCRIM_HOME, "pharos.json"), JSON.stringify({ v: 1, kind: "pharos-pointer", lib: path.resolve(LIB), sha256: "0".repeat(64) }));
d = await openDoor(); ok("a lib that does not match the pinned sha is refused", !d.on && /not the pinned one/.test(d.why));
fs.writeFileSync(path.join(process.env.SCRIM_HOME, "pharos.json"), JSON.stringify({ v: 1, kind: "pharos-pointer", lib: path.resolve(LIB), sha256: sha }));
const SECRET = "Rebecca Thornton"; d = await openDoor({ forbid: () => [SECRET] }); ok("pinned lib: door ON", d.on, d.why);
const kinds = (d.fold({ kind: "kind" }) || []).map((e) => e.body.name); ok("all four kinds are declared as entries, with their cells", Object.keys(KINDS).every((k) => kinds.includes(k)), kinds.join(" "));
const before = (d.fold({}) || []).length; d.declareAll(); ok("declaring again writes nothing (idempotent)", (d.fold({}) || []).length === before);
const e1 = d.weave({ cell: "SIG·Figure", kind: "scrim.seal", addr: "req:abc", body: { sealed: 3, classes: { NAME: 1, EMAIL: 2 }, level: 1, degraded: false } }); ok("a seal entry is woven and read back", !!e1 && (d.fold({ kind: "scrim.seal" }) || []).length === 1);
ok("an entry holding a REAL value is refused by the guard", d.weave({ cell: "INS·Figure", kind: "scrim.being", addr: "n:1", body: { note: `met ${SECRET}` } }) === null && /FORBIDDEN_VALUE/.test(d.counts.lastReason));
ok("a wrong cell for a declared kind is refused by pharos itself", d.weave({ cell: "NUL·Ground", kind: "scrim.seal", addr: "req:z", body: {} }) === null && /KIND_CELL_MISMATCH/.test(d.counts.lastReason));
ok("an undeclared kind is refused", d.weave({ cell: "SEG·Figure", kind: "scrim.unknown", addr: "x", body: {} }) === null && /UNDECLARED_KIND/.test(d.counts.lastReason));
let r = await gatedRead(d, { addr: "text:abc", body: (x) => ({ lang: "rus", spans: x }), basis: { reader: "test" } }, async () => [[0, 5]]); ok("a read is written before its result is returned", r.logged && (d.fold({ kind: "scrim.read" }) || []).length === 1 && JSON.stringify(r.result) === "[[0,5]]");
try { await gatedRead(d, { addr: "text:def", body: () => ({ note: SECRET }) }, async () => [[1, 2]]); ok("a read whose entry cannot be written DISCARDS its result", false); } catch (e) { ok("a read whose entry cannot be written DISCARDS its result", e.code === "PHAROS_REFUSED"); }
const bytes = fs.readdirSync(process.env.PHAROS).filter((f) => f.endsWith(".phr")).map((f) => fs.readFileSync(path.join(process.env.PHAROS, f)).toString("latin1")).join(""); ok("the log's bytes hold no real value", !bytes.includes(SECRET)); ok("scrim wrote only its own writer file", fs.readdirSync(process.env.PHAROS).every((f) => f.startsWith("scrim") || !f.endsWith(".phr")), fs.readdirSync(process.env.PHAROS).join(" "));
fs.rmSync(T, { recursive: true }); process.exit(bad ? 1 : 0);
