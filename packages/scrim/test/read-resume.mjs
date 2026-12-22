// read-resume.mjs — resume, don't reread: a text already read (same hash, same reader) is recalled from the log; only new texts are read; a new reader version supersedes.
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import crypto from "node:crypto";
const LIB = process.env.PHAROS_LIB; if (!LIB) { console.error("scrim: PHAROS_LIB must be set"); process.exit(64); }
const T = fs.mkdtempSync(path.join(os.tmpdir(), "scrim-rr-")); process.env.SCRIM_HOME = path.join(T, "home"); process.env.PHAROS = path.join(T, "log"); fs.mkdirSync(process.env.SCRIM_HOME, { recursive: true });
fs.writeFileSync(path.join(process.env.SCRIM_HOME, "pharos.json"), JSON.stringify({ v: 1, kind: "pharos-pointer", lib: path.resolve(LIB), sha256: crypto.createHash("sha256").update(fs.readFileSync(LIB)).digest("hex") }));
const { openDoor, readWithRecall } = await import("../src/pharos.mjs"); const door = await openDoor();
let bad = 0; const ok = (n, c, x = "") => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (x ? "  " + x : "")); };
let calls = 0; const reader = async (batch) => { calls += batch.length; return batch.map((t) => (t.includes("Maria") ? [[t.indexOf("Maria"), t.indexOf("Maria") + 5]] : [])); };   // a stand-in reader: finds "Maria"
const basis = { reader: "standin 1", language: "eng", mode: "propn" }, run = (texts, b = basis, extra = {}) => readWithRecall(door, { lang: "eng", mode: "propn", texts, basis: b, readFn: reader, addrOf: () => "run:" + Math.random(), ...extra });
const A = ["Maria went home", "nothing here", "see Maria again"];
let r = await run(A); ok("first run reads everything and logs one entry", r.read === 3 && r.recalled === 0 && !!r.entry && JSON.stringify(r.results) === "[[[0,5]],[],[[4,9]]]", `read ${r.read}`);
const n1 = (door.fold({ kind: "scrim.read" }) || []).length; calls = 0; r = await run(A);
ok("the same texts again: ZERO reads, everything recalled, no new entry", r.read === 0 && r.recalled === 3 && calls === 0 && (door.fold({ kind: "scrim.read" }) || []).length === n1);
ok("a text read with NO names is recalled too (not mistaken for unread)", r.results[1].length === 0 && calls === 0);
calls = 0; r = await run([...A, "Maria left"]);
ok("one new text: only that one is read; the others are recalled", r.read === 1 && r.recalled === 3 && calls === 1);
const last = (door.fold({ kind: "scrim.read" }) || []).at(-1); ok("the new entry names the entries it resumed from (of)", last.of.length >= 1 && last.of.every((id) => (door.fold({}) || []).some((e) => e.id === id)));
calls = 0; r = await run(A, { ...basis, reader: "standin 2" }); ok("a NEW reader version rereads (a new basis), and supersedes without erasing", r.read === 3 && calls === 3 && (door.fold({ kind: "scrim.read" }) || []).length === n1 + 2);
calls = 0; r = await run(["see Maria again", "Maria went home"]); ok("order and duplicates are handled: results follow the input order", JSON.stringify(r.results) === "[[[4,9]],[[0,5]]]" && calls === 0);
const bytes = fs.readdirSync(process.env.PHAROS).filter((f) => f.endsWith(".phr")).map((f) => fs.readFileSync(path.join(process.env.PHAROS, f)).toString("latin1")).join(""); ok("the log holds hashes and offsets, never the text", !bytes.includes("went home") && !bytes.includes("see Maria"));
const off = await (async () => { process.env.SCRIM_HOME = path.join(T, "nohome"); return openDoor(); })(); let refused = false; try { await readWithRecall(off, { lang: "eng", mode: "propn", texts: ["x"], basis, readFn: reader }); } catch (e) { refused = e.code === "PHAROS_OFF"; } ok("door off: a NEW read is refused (and a recalled one would not need it)", refused);
fs.rmSync(T, { recursive: true }); process.exit(bad ? 1 : 0);
