#!/usr/bin/env node
// audit.mjs [OUTBOX] — verifies the hash chain + that stored files still match what was logged; writes OUTBOX/audit.html
import fs from "node:fs"; import path from "node:path"; import crypto from "node:crypto";
const OUT = process.argv[2] || path.join(process.cwd(), "outbox"); const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const L = fs.readFileSync(path.join(OUT, "prompt-log.jsonl"), "utf8").trim().split("\n").map((x) => JSON.parse(x));
let prev = "0".repeat(64), ok = true, rows = "";
for (const e of L) { const { hash, ...b } = e; const dir = path.join(OUT, e.n);
  const chain = e.prev === prev && sha(JSON.stringify(b)) === hash;
  const to = e.mode !== "frame" && !!e.mode; const files = (to ? sha(fs.readFileSync(path.join(dir, "reading.txt"), "utf8")) === e.sent_reading_sha && !fs.existsSync(path.join(dir, "frame.png")) : sha(fs.readFileSync(path.join(dir, "frame.png"))) === e.sent_frame_sha) && sha(fs.readFileSync(path.join(dir, "prompt.txt"), "utf8")) === e.sent_prompt_sha;
  ok = ok && chain && files; prev = hash;
  const esc = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  rows += `<section><h3>#${e.n} ${e.at} ${chain && files ? "✓ intact" : "✗ TAMPERED"}</h3><p>frame redactions: ${e.frame_redactions} ${JSON.stringify(e.frame_proxies)} · prompt redactions: ${JSON.stringify(e.prompt_proxies)}</p><div style="display:flex;gap:16px">${to ? `<pre style="white-space:pre-wrap;max-width:55%;border:1px solid #888;padding:6px">TEXT-ONLY (no pixels sent)\n${esc(fs.readFileSync(path.join(dir, "reading.txt"), "utf8"))}</pre>` : `<img src="${e.n}/frame.png" style="max-width:55%;border:1px solid #888">`}<pre style="white-space:pre-wrap">${esc(fs.readFileSync(path.join(dir, "prompt.txt"), "utf8"))}</pre></div></section>`; }
fs.writeFileSync(path.join(OUT, "audit.html"), `<meta charset=utf-8><title>What the frontier saw</title><body style="font:14px system-ui;max-width:1100px;margin:2em auto"><h1>What the frontier saw — ${ok ? "chain verified" : "CHAIN BROKEN"}</h1><p>Every image and prompt below is the exact bytes handed to the agent. Originals never leave the Mac (only a hash is kept).</p>${rows}`);
console.log(ok ? `verified ${L.length} entries -> ${OUT}/audit.html` : "CHAIN BROKEN"); process.exit(ok ? 0 : 1);
