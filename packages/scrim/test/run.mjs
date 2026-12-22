#!/usr/bin/env node
// run.mjs — runs every suite in its own process. A suite whose handed-in external
// (a library or tool the owner supplies) is absent is reported SKIP, never a pass.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
const dir = path.dirname(fileURLToPath(import.meta.url));
const need = { fold: ["SCRIM_LOOK"], falsify: ["SCRIM_LOOK"], vision: ["SCRIM_LOOK"], pharos: ["PHAROS_LIB"], "read-resume": ["PHAROS_LIB"], "proxy-pharos": ["PHAROS_LIB"], cube: ["PHAROS_LIB"] };
const suites = ["syntax", "serve", "proxy", "proxy-falsify", "decode", "safe", "names", "decide", "fold", "falsify", "vision", "pharos", "read-resume", "proxy-pharos", "cube"];
let fail = 0; const rows = [];
for (const s of suites) {
  const miss = (need[s] || []).filter((k) => !process.env[k]);
  if (miss.length) { rows.push([s, "SKIP", "needs " + miss.join(", ")]); continue; }
  const r = spawnSync(process.execPath, [path.join(dir, s + ".mjs")], { stdio: "pipe", env: process.env });
  if (r.status === 0) rows.push([s, "PASS", ""]); else { fail++; rows.push([s, "FAIL", "exit " + r.status]); process.stderr.write(String(r.stdout).slice(-1500) + String(r.stderr).slice(-1500)); }
}
for (const [s, st, why] of rows) console.log(st.padEnd(5), s.padEnd(14), why);
process.exit(fail ? 1 : 0);
