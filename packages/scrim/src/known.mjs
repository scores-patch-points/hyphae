#!/usr/bin/env node
// scrim known [add <term>] — the owner's own identifiers sealed in every form. Shows what is learned from the machine; the terms themselves are shown masked.
import fs from "node:fs"; import path from "node:path"; import { applyConfig, home, knownTerms } from "./config.mjs"; applyConfig();
const [c, ...a] = process.argv.slice(2);
if (c === "add" && a.length) { fs.mkdirSync(home(), { recursive: true }); fs.appendFileSync(path.join(home(), "known.txt"), a.join(" ") + "\n"); console.log("added (masked):", a.join(" ").replace(/./g, (ch, i) => (i < 1 ? ch : "*"))); }
else for (const k of knownTerms()) console.log(`${k.cls.padEnd(7)} ${k.term[0]}${"*".repeat(Math.max(0, k.term.length - 1))}  (${k.term.length} chars)`);
