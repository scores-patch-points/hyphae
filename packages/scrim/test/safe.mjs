// safe.mjs — the safe-word handshake must be impossible to shortcut. Drives the real hook with fake transcripts.
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { spawnSync } from "node:child_process";
const T = fs.mkdtempSync(path.join(os.tmpdir(), "scrim-safe-")), BIN = new URL("../bin/scrim.mjs", import.meta.url).pathname, TX = path.join(T, "transcript.jsonl");
const env = (extra = {}) => ({ ...process.env, SCRIM_HOME: T, SCRIM_CONFIG: process.env.SCRIM_CONFIG || path.join(process.env.HOME, ".scrim", "config.json"), SCRIM_NER: "", ...extra });
const run = (prompt, { session = "s1", extra = {} } = {}) => { const r = spawnSync(BIN, ["hook"], { input: JSON.stringify({ prompt, session_id: session, transcript_path: TX }), env: env(extra), encoding: "utf8" }); const o = r.stdout.trim() ? JSON.parse(r.stdout) : null; return { blocked: o?.decision === "block", reason: o?.reason || "", ctx: o?.hookSpecificOutput?.additionalContext || "", empty: !o }; };
const say = (t) => fs.writeFileSync(TX, JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: t }] } }) + "\n");
let bad = 0; const ok = (n, c, x = "") => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (x ? "  " + x : "")); };
const init = spawnSync(BIN, ["safe", "init", "4"], { env: env(), encoding: "utf8" }); const W = init.stdout.split("\n").filter((l) => /^\s*\d+\. /.test(l)).map((l) => l.replace(/^\s*\d+\.\s*/, "").trim()); ok("init prints 4 words", W.length === 4, W[0]);
ok("words are not stored in the clear", !fs.readFileSync(path.join(T, "safe.json"), "utf8").includes(W[0].split("-")[0]) && (fs.statSync(path.join(T, "safe.json")).mode & 0o77) === 0);
const P = "mail jane.doe@gmail.com the notes";
ok("no word: normal filtering", run(P).blocked);
ok("word + text at step 1 is refused (word must be alone)", /by itself/i.test(run(`${W[0]} ${P}`).reason));
let r = run(W[0]); const nonce = (r.ctx.match(/ref ([0-9a-f]{6})/) || [])[1]; ok("step 1: word alone starts a challenge for the model", !r.blocked && !!nonce && /ONLY this sentence/.test(r.ctx), "nonce " + nonce);
say("Sure, happy to help with that."); ok("step 3 before the model asked: refused", /has not asked/.test(run(`${W[0]} ${P}`).reason));
say(`Override requested (ref ${nonce}). To confirm, send your safe word again together with the message you want sent unfiltered.`);
ok("word alone again: refused (needs the message too)", /TOGETHER/.test(run(W[0]).reason));
ok("a DIFFERENT session cannot complete it", /different session/.test(run(`${W[0]} ${P}`, { session: "other" }).reason));
r = run(`${W[0]} ${P}`); ok("step 3: word + message after the model asked: ALLOWED", r.empty && !r.blocked);
ok("override is logged, with no content", /override/.test(fs.readFileSync(path.join(T, "hook.log"), "utf8")) && !fs.readFileSync(path.join(T, "hook.log"), "utf8").includes("jane.doe"));
ok("the word is burned: reuse falls back to normal filtering", run(`${W[0]} ${P}`).blocked);
ok("a wrong word does nothing", run("quilt-marrow-sandal-47 " + P).blocked);
// expiry
r = run(W[1]); const n2 = (r.ctx.match(/ref ([0-9a-f]{6})/) || [])[1]; say(`ok (ref ${n2})`);
ok("expired challenge (6 min later) is not honoured", run(`${W[1]} ${P}`, { extra: { SCRIM_NOW: String(Date.now() + 6 * 60 * 1000) } }).blocked);
ok("and that word is now burned", run(W[1]).blocked === false && !/ref [0-9a-f]{6}/.test(run(W[1]).ctx));
// a nonce from a different challenge does not work
run(W[2]); say("Override requested (ref deadbe)."); ok("a wrong ref in the assistant message is refused", /has not asked/.test(run(`${W[2]} ${P}`).reason));
ok("revoke removes everything", /revoked/.test(spawnSync(BIN, ["safe", "revoke"], { env: env(), encoding: "utf8" }).stdout) && run(`${W[3]} ${P}`).blocked);
fs.rmSync(T, { recursive: true }); process.exit(bad ? 1 : 0);
