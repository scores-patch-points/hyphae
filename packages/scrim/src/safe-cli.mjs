#!/usr/bin/env node
// scrim safe init [n] | status | revoke
import { init, status, revoke } from "./safe.mjs"; import { applyConfig } from "./config.mjs"; applyConfig();
const [c, n] = process.argv.slice(2);
if (c === "init") { const ws = init(Number(n) || 12); console.log("One-time safe words (shown ONCE; store them in a password manager). Each works once.\nHandshake: send a word BY ITSELF -> the assistant asks for confirmation -> send the word again WITH your message.\n"); ws.forEach((w, i) => console.log(String(i + 1).padStart(2) + ". " + w)); }
else if (c === "status") { const s = status(); console.log(s ? JSON.stringify(s) : "no safe words set (scrim safe init)"); }
else if (c === "revoke") console.log(revoke() ? "revoked all safe words" : "none set");
else console.log("scrim safe init [n] | status | revoke");
