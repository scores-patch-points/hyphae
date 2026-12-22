#!/usr/bin/env node
// scrim front: put scrim in front of coding. v0 = Claude Code's UserPromptSubmit hook. Prints the change; changes nothing without --enable.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "bin", "scrim.mjs"), file = path.join(process.env.HOME, ".claude", "settings.json");
const cmd = `${process.env.SCRIM_PII ? `SCRIM_PII="${process.env.SCRIM_PII}" ` : ""}node ${bin} hook`; const entry = { hooks: [{ type: "command", command: cmd }] };
console.log(`This adds one UserPromptSubmit hook to ${file}:\n${JSON.stringify(entry, null, 2)}`);
if (!process.argv.includes("--enable")) { console.log("\n(dry run — nothing changed. Re-run with --enable to apply; a backup is written first.)"); process.exit(0); }
const cur = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {}; fs.writeFileSync(file + ".scrim-backup", JSON.stringify(cur, null, 2));
((cur.hooks ||= {}).UserPromptSubmit ||= []); if (!JSON.stringify(cur.hooks.UserPromptSubmit).includes("scrim")) cur.hooks.UserPromptSubmit.push(entry);
fs.writeFileSync(file, JSON.stringify(cur, null, 2)); console.log("applied; backup at " + file + ".scrim-backup");
