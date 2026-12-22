// pharos.mjs — scrim's own door onto the shared log (pharos). Modelled on the door pattern the suite uses; imports no other repo.
// scrim knows pharos by a POINTER ({lib, sha256}, written by `scrim pharos init`), refuses a lib whose bytes do not match the pin, and writes as writer "scrim"
// (one <writer>.phr file inside the log's folder; other writers' files are never touched).
//   pointer = opts.pointer, else $SCRIM_PHAROS_JSON, else <scrim home>/pharos.json     log = opts.log, else $PHAROS_LOG, else "default"     folder = opts.dir, else $PHAROS, else ~/.pharos/<log>
// NO REAL VALUE IS EVER WRITTEN. The door takes a `forbid` list (the vault's real values) and refuses any entry whose JSON contains one. Entries carry text hashes, offsets, alias ids, counts.
// A door that is off says why and writes nothing; callers decide what a miss costs (reads: refuse, per the suite's law; seal logs: best effort, counted).
import fs from "node:fs"; import path from "node:path"; import crypto from "node:crypto"; import os from "node:os"; import { pathToFileURL } from "node:url";
import { home } from "./config.mjs";
export const WRITER = "scrim", TOKEN = /^[A-Za-z0-9._-]+$/;
// kind -> [cell, why]. Kinds are DECLARED as entries, once, before their first mark.
export const KINDS = {
  "scrim.read": ["SEG·Figure", "a text was read for personal names (text hash, language, offsets of what the reader took as a name; never the text)"],
  "scrim.being": ["INS·Figure", "a being (a name) was found and sealed under an alias id; the alias stands for a value the vault holds, the value is never written here"],
  "scrim.seal": ["SIG·Figure", "a request or screen was sealed: how many values, under which alias classes, at which level, whether the local model was down"],
  "scrim.decision": ["REC·Figure", "Penelope's landed verdicts for a request: how many candidate spans stood at each state (unheard/waiting/held/contested/refused), under which sources, and which sources refused; never a value"],
  "scrim.measure": ["EVA·Pattern", "a detector was scored on a labelled held-out set: split, size, recall, precision, noise; every number carries its split and stamp"],
};
export const HOLON = { name: "scrim", ground: ["scrim.read"], figure: ["scrim.being", "scrim.seal"], pattern: ["scrim.decision", "scrim.read", "scrim.measure"], out: ["scrim.decision"] };
/** declare scrim's holon once (idempotent): a loop rebuilds its ground from the log (scrim.read: what was already read), senses (beings, seals), writes its pattern (decisions, measures), which is the next loop's ground. */
export function declareHolon(door) { if (!door.on) return null; const have = (door.fold({ kind: "holon" }) ?? []).find((e) => e.body?.name === HOLON.name); return have || door.weave({ cell: "DEF·Pattern", kind: "holon", addr: `holon:${HOLON.name}`, body: HOLON }); }
export async function openDoor({ pointer = null, log = null, dir = null, writer = WRITER, forbid = () => [] } = {}) {
  const counts = { woven: 0, refused: 0, lastReason: null };
  const off = (why) => ({ on: false, why, log: null, counts, weave: () => { counts.refused += 1; counts.lastReason = why; return null; }, declareAll: () => null, fold: () => null });
  try {
    const name = log ?? process.env.PHAROS_LOG ?? "default"; if (!TOKEN.test(name)) return off(`log name must be a plain token: ${name}`);
    const ptrPath = pointer ?? process.env.SCRIM_PHAROS_JSON ?? path.join(home(), "pharos.json"); if (!fs.existsSync(ptrPath)) return off(`no pharos pointer at ${ptrPath} (scrim pharos init --lib <path to pharos lib/pharos.mjs>)`);
    const ptr = JSON.parse(fs.readFileSync(ptrPath, "utf8")), lib = path.resolve(path.dirname(ptrPath), String(ptr.lib)), got = crypto.createHash("sha256").update(fs.readFileSync(lib)).digest("hex");
    if (got !== ptr.sha256) return off(`pharos lib at ${lib} is not the pinned one (${got.slice(0, 12)} vs ${String(ptr.sha256).slice(0, 12)})`);
    const P = await import(pathToFileURL(lib).href), folder = dir ?? process.env.PHAROS ?? path.join(os.homedir(), ".pharos", name), h = P.open(name, { writer, dir: folder });
    const weave = (input) => {
      try { const j = JSON.stringify(input); for (const v of forbid()) if (v && v.length >= 4 && j.includes(v)) { counts.refused += 1; counts.lastReason = "FORBIDDEN_VALUE an entry held a real value"; return null; }   // the privacy guard
        const e = P.weave(h, input); counts.woven += 1; return e; }
      catch (e) { counts.refused += 1; counts.lastReason = `${e?.code ?? "ERR"} ${e?.message ?? e}`; return null; }
    };
    const fold = (filter = {}) => { try { return P.fold(h, filter).entries; } catch (e) { counts.lastReason = String(e?.message ?? e); return null; } };
    const declareAll = () => { for (const [kind, [cell, why]] of Object.entries(KINDS)) { const have = (fold({ kind: "kind" }) ?? []).find((e) => e.body?.name === kind); if (!have) weave({ cell: "DEF·Figure", kind: "kind", addr: `kind:${kind}`, body: { name: kind, cell, why } }); } };
    declareAll();
    return { on: true, why: "open", log: name, folder, counts, weave, fold, declareAll, file: h.file };
  } catch (e) { return off(`could not open pharos: ${e?.message ?? e}`); }
}
/** The suite's law: a read that cannot be written does not happen. run() is only called if the door is on; the entry is written AFTER the read but BEFORE the result is returned, and a failed write discards the result. */
export async function gatedRead(door, meta, run, { allowUnlogged = false } = {}) {
  if (!door.on) { if (allowUnlogged) return { result: await run(), logged: false, why: door.why }; throw Object.assign(new Error(`scrim: a read that cannot be written does not happen (${door.why})`), { code: "PHAROS_OFF" }); }
  const result = await run(), e = door.weave({ cell: "SEG·Figure", kind: "scrim.read", addr: meta.addr, body: meta.body(result), basis: meta.basis || {} });
  if (!e && !allowUnlogged) throw Object.assign(new Error(`scrim: read discarded, its entry could not be written (${door.counts.lastReason})`), { code: "PHAROS_REFUSED" });
  return { result, logged: !!e, entry: e };
}

// ---- RESUME, NOT REREAD ------------------------------------------------------------------------------------------------------------------------------
// The log is append-only and causal, so a text already read need not be read again: fold BACKWARDS from the tail, take the latest entry that covers this text (same text hash, same reader and
// language and mode), and recall its result. Only texts with no such entry are read; one new entry covers just those and names, in `of`, the entries the recalled results came from.
// A different reader version is a different basis: those texts are read again and the new entry supersedes (nothing is erased). Returns { results, recalled, read, entry }.
import { createHash } from "node:crypto";
export const sha12 = (t) => createHash("sha256").update(t).digest("hex").slice(0, 12);
export async function readWithRecall(door, { lang, mode, texts, basis, readFn, addrOf = () => `run:${lang}:${mode}:${Date.now()}`, allowUnlogged = false }) {
  const key = (e) => e.basis?.reader === basis.reader && e.basis?.language === lang && e.basis?.mode === mode;
  const have = new Map(), from = new Set();   // sha12 -> spans, newest entry wins (we scan from the tail)
  if (door.on) { const es = door.fold({ kind: "scrim.read" }) ?? []; for (let i = es.length - 1; i >= 0; i--) { const e = es[i]; if (!key(e)) continue; for (const [h, sp] of e.body?.reads ?? []) if (!have.has(h)) { have.set(h, sp); from.add(e.id); } } }
  const hashes = texts.map(sha12), todo = [...new Set(hashes.filter((h) => !have.has(h)))], idx = new Map(hashes.map((h, i) => [h, i]));
  const fresh = todo.length ? await readFn(todo.map((h) => texts[idx.get(h)])) : [];
  todo.forEach((h, i) => have.set(h, fresh[i]));
  let entry = null;
  if (todo.length) { const meta = { addr: addrOf(), basis, body: () => ({ language: lang, mode, texts: todo.length, reads: todo.map((h, i) => [h, fresh[i]]), recalled_from: [...from].length }) };
    const w = door.on ? door.weave({ cell: "SEG·Figure", kind: "scrim.read", addr: meta.addr, body: meta.body(), basis, ...(from.size ? { of: [...from] } : {}) }) : null;
    if (!w && !allowUnlogged) throw Object.assign(new Error(`scrim: read discarded, its entry could not be written (${door.on ? door.counts.lastReason : door.why})`), { code: door.on ? "PHAROS_REFUSED" : "PHAROS_OFF" }); entry = w; }
  return { results: hashes.map((h) => have.get(h)), recalled: hashes.length - todo.length, read: todo.length, entry };
}
