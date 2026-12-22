#!/usr/bin/env node
// scrim names build --given baby-names.csv --surnames surnames.csv [--surname-min 500]   writes ~/.scrim/data/{given,surnames}.txt (public aggregate name lists, no personal data) and points the config at them
// scrim names status
import fs from "node:fs"; import path from "node:path"; import { applyConfig, home, readConfig, writeConfig } from "./config.mjs"; applyConfig();
const a = process.argv.slice(2), val = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; }, D = path.join(home(), "data");
if (a[0] === "build") {
  const gf = val("--given"), sf = val("--surnames"), min = Number(val("--surname-min", 500)); if (!gf || !sf) { console.error("scrim: --given and --surnames files are required (this tool never downloads)"); process.exit(64); }
  const rows = (f) => fs.readFileSync(f, "utf8").split("\n").slice(1).map((l) => l.match(/^(?:"([^"]*)"|([^,]*)),/) ).filter(Boolean);
  const given = new Set(); for (const l of fs.readFileSync(gf, "utf8").split("\n").slice(1)) { const m = l.match(/^\d+,"([^"]+)"/); if (m && /^[A-Za-z'’-]{2,}$/.test(m[1])) given.add(m[1].toLowerCase()); }
  const sur = new Set(); for (const l of fs.readFileSync(sf, "utf8").split("\n").slice(1)) { const c = l.split(","); if (c[0] && Number(c[2]) >= min && /^[A-Za-z'’-]{2,}$/.test(c[0])) sur.add(c[0].toLowerCase()); }
  const strong = new Set(); for (const l of fs.readFileSync(sf, "utf8").split("\n").slice(1)) { const q = l.split(","); if (q[0] && Number(q[2]) >= 20000 && /^[A-Za-z'’-]{2,}$/.test(q[0])) strong.add(q[0].toLowerCase()); }   // very common surnames (Brown, White, Page): a dictionary word may serve as a surname only if it is one of these
  fs.mkdirSync(D, { recursive: true, mode: 0o700 }); fs.writeFileSync(path.join(D, "surnames-strong.txt"), [...strong].sort().join("\n") + "\n"); fs.writeFileSync(path.join(D, "given.txt"), [...given].sort().join("\n") + "\n"); fs.writeFileSync(path.join(D, "surnames.txt"), [...sur].sort().join("\n") + "\n");
  const c = readConfig(); writeConfig({ env: { ...(c.env || {}), SCRIM_NAMES_DIR: D } }); console.log(`given ${given.size}, surnames ${sur.size} (count >= ${min}) -> ${D}`);
} else { const d = process.env.SCRIM_NAMES_DIR; console.log(d && fs.existsSync(path.join(d, "given.txt")) ? `ready: ${d} (given ${fs.readFileSync(path.join(d, "given.txt"), "utf8").split("\n").length - 1}, surnames ${fs.readFileSync(path.join(d, "surnames.txt"), "utf8").split("\n").length - 1})` : "not built (scrim names build --given … --surnames …)"); }
