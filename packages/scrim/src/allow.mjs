#!/usr/bin/env node
// scrim allow add <term> | list | seed [--write] — manage terms that look like personal names but are your own projects/agents.
// seed derives candidates from material on this machine (git/npm project folders in $HOME, ledger names in ~/.pharos) and prints them; --write adds them.
import fs from "node:fs"; import path from "node:path"; import { home, allowTerms, readConfig, writeConfig } from "./config.mjs";
const [cmd, ...a] = process.argv.slice(2), H = process.env.HOME, file = path.join(home(), "allow.txt");
const read = () => { try { return fs.readFileSync(file, "utf8"); } catch { return ""; } };
const add = (terms) => { const have = allowTerms(); const fresh = [...new Set(terms.map((t) => t.toLowerCase()))].filter((t) => t && !have.has(t)); if (fresh.length) { fs.mkdirSync(home(), { recursive: true }); fs.appendFileSync(file, (read() && !read().endsWith("\n") ? "\n" : "") + fresh.join("\n") + "\n"); } return fresh; };
if (cmd === "add") { const f = add([a.join(" ")]); console.log(f.length ? `allowed: ${f[0]}` : "already allowed or empty"); }
else if (cmd === "list") console.log([...allowTerms()].sort().join("\n") || "(empty)");
else if (cmd === "seed") {
  const out = new Set();
  const clean = (t) => t.toLowerCase().replace(/[^a-z0-9]/g, "");
  for (const d of fs.readdirSync(H, { withFileTypes: true })) { if (!d.isDirectory() || d.name.startsWith(".")) continue; const p = path.join(H, d.name); if (!(fs.existsSync(path.join(p, ".git")) || fs.existsSync(path.join(p, "package.json")))) continue; for (const t of [d.name, d.name.split(/[-_. ]/)[0]]) if (/^[A-Za-z][A-Za-z0-9-]{2,}$/.test(t)) out.add(t.toLowerCase()); }
  try { for (const f of fs.readdirSync(path.join(H, "evolution-audit", "clones"))) { const n = f.replace(/^.*__/, ""); if (/^[A-Za-z][A-Za-z0-9-]{4,}$/.test(n) && !/bradshaw/i.test(n)) out.add(n.toLowerCase()); } } catch {}
  try { for (const f of fs.readdirSync(path.join(H, ".pharos", "default"))) { const t = f.split(/[.-]/)[0]; if (/^[A-Za-z]{3,}$/.test(t)) out.add(t.toLowerCase()); } } catch {}
  for (const f of ["elinor", "audrey", "prentice"]) try { if (fs.existsSync(path.join(H, ".fold", f + "-log")) || fs.existsSync(path.join(H, ".pharos", "default", f + ".phr"))) out.add(f); } catch {}
  const list = [...out].sort(); console.log(list.join(" ")); if (a.includes("--write")) console.log(`\nadded ${add(list).length} term(s) to ${file}`); else console.log("\n(not written; re-run with --write)");
} else console.log("scrim allow add <term> | list | seed [--write]");
