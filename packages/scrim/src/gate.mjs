#!/usr/bin/env node
import { need, piiSpec } from "./need.mjs";
// gate.mjs <frame.png> "<prompt text>" [--outbox DIR]
// The ONLY path to the frontier agent: lints frame + prompt locally, stores exactly what would be sent, chains a log line.
import { execFileSync } from "node:child_process"; import fs from "node:fs"; import path from "node:path"; import crypto from "node:crypto";
import { levelNow } from "./level.mjs"; import { sanitizePrompt } from "./sanitize.mjs"; const { Vault } = await import("./vault.mjs");
const a = process.argv.slice(2); const fi = a.indexOf("--fold"); if (fi >= 0) process.env.SCRIM_FOLD_SESSION = a.splice(fi, 2)[1]; if (a.includes("--fold-reset")) { process.env.SCRIM_FOLD_RESET = "1"; a.splice(a.indexOf("--fold-reset"), 1); }
const oi = a.indexOf("--outbox");
const OUT = oi >= 0 ? a.splice(oi, 2)[1] : path.join(process.cwd(), "outbox");
const vi = a.indexOf("--vault"); const VF = vi >= 0 ? a.splice(vi, 2)[1] : path.join(process.cwd(), "vault.json"); const vault = new Vault(VF);
const [frame, prompt = ""] = a; fs.mkdirSync(OUT, { recursive: true });
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const logf = path.join(OUT, "prompt-log.jsonl");
const lines = fs.existsSync(logf) ? fs.readFileSync(logf, "utf8").trim().split("\n").filter(Boolean) : [];
const prev = lines.length ? JSON.parse(lines.at(-1)).hash : "0".repeat(64), n = String(lines.length + 1).padStart(4, "0");
// prompt text (levels: see level.mjs)
const level = levelNow(); let R; try { R = await sanitizePrompt(prompt, vault, level); } catch (e) { if (e.code === 65) { console.error(e.message); process.exit(65); } throw e; } const { sent, pc, spans: sp } = R;
{ const { deobfuscate } = await import(piiSpec()), { detectPII, resolve } = await import(piiSpec()); const dt = deobfuscate(prompt), raw = new Set(resolve(detectPII(prompt)).map((s) => s.cls + prompt.slice(s.start, s.end))), de = resolve(detectPII(dt));
  if (de.length && !de.every((s) => raw.has(s.cls + dt.slice(s.start, s.end)))) { console.error("scrim: the prompt hides personal information behind obfuscation (spaced digits, 'dot'/'at'). Nothing sent. Rewrite it plainly."); process.exit(65); } }
// frame
const dir = path.join(OUT, n); fs.mkdirSync(dir);
const rep = JSON.parse(execFileSync("node", [new URL("./lint-frame.mjs", import.meta.url).pathname, frame, path.join(dir, "frame.png"), "--vault", VF], { encoding: "utf8" }));
fs.writeFileSync(path.join(dir, "prompt.txt"), sent);
const textOnly = rep.mode !== "frame"; const fp = path.join(dir, "frame.png");
if (textOnly) fs.renameSync(path.join(dir, "frame.png.reading.txt"), path.join(dir, "reading.txt"));
const body = { level, mode: rep.mode, fold: rep.fold || null, n, at: rep.at, original_frame_sha: sha(fs.readFileSync(frame)).slice(0, 16), sent_frame_sha: textOnly ? null : sha(fs.readFileSync(fp)), sent_reading_sha: textOnly ? sha(fs.readFileSync(path.join(dir, "reading.txt"), "utf8")) : null, sent_prompt_sha: sha(sent), frame_redactions: rep.redacted, frame_faces: rep.faces, frame_image_regions: rep.image_regions, frame_proxies: rep.proxies, prompt_proxies: pc, prev };
fs.appendFileSync(logf, JSON.stringify({ ...body, hash: sha(JSON.stringify(body)) }) + "\n");
console.log(JSON.stringify({ send: { frame: textOnly ? null : fp, reading: textOnly ? path.join(dir, "reading.txt") : null, prompt: path.join(dir, "prompt.txt") }, redacted: rep.redacted + (sp.length) }));
