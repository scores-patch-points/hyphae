#!/usr/bin/env node
// UserPromptSubmit hook: if the prompt carries PII, block it and hand back the proxied text to resend. Real values are never echoed.
import fs from "node:fs"; import path from "node:path"; import { need } from "./need.mjs"; import { Vault } from "./vault.mjs";
import { sanitizePrompt } from "./sanitize.mjs"; import { levelNow } from "./level.mjs";
const home = process.env.SCRIM_HOME || path.join(process.env.HOME, ".scrim"); fs.mkdirSync(home, { recursive: true });
const vault = new Vault(path.join(home, "vault.json"));
const input = JSON.parse(fs.readFileSync(0, "utf8") || "{}"), prompt = input.prompt || "";
{ const { handle } = await import("./safe.mjs"); const s = handle(input);   // the safe-word handshake runs BEFORE any filtering
  if (s?.block) { console.log(JSON.stringify({ decision: "block", reason: s.block })); process.exit(0); }
  if (s?.context) { console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: s.context } })); process.exit(0); }
  if (s?.allow) { try { fs.appendFileSync(path.join(home, "hook.log"), JSON.stringify({ at: new Date().toISOString(), override: true, session: input.session_id || null }) + "\n"); } catch {} process.exit(0); } }
const level = levelNow(), { sent, spans } = await sanitizePrompt(prompt, vault, level);
if (!spans.length) process.exit(0);
const kinds = [...new Set(spans.map((s) => s.cls))].join(", ");
const shape = (t) => t.replace(/[A-Z]/g, "A").replace(/[a-z]/g, "a").replace(/[0-9]/g, "9").slice(0, 24);   // letters/digits masked: length and form only, never the value
fs.appendFileSync(path.join(home, "hook.log"), JSON.stringify({ at: new Date().toISOString(), level, blocked: spans.length, kinds, shapes: spans.map((s) => `${s.cls}:${shape(prompt.slice(s.start, s.end))}`), session: input.session_id || null }) + "\n");   // classes and counts only, never values
// ONE line: some UIs (the phone app) show only the first line of a block reason, which hid the safe text and lost the user's message.
console.log(JSON.stringify({ decision: "block", reason: `scrim blocked this (found: ${kinds}). Resend this safe version, values swap back locally → ${sent.replace(/\s*\n\s*/g, " ⏎ ")}  [a flagged word that is your own project or agent, not a person: run scrim allow add <word>]` }));
