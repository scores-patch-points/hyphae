// realprompts.mjs — how often the live guard would block YOUR real prompts, and on what (masked shapes only; no text is printed).
//   SCRIM_PROMPTS=/path/myprompts.json node test/realprompts.mjs [--limit N] [--ner N]
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { applyConfig } from "../src/config.mjs"; applyConfig();
import { Vault } from "../src/vault.mjs"; import { sanitizePrompt } from "../src/sanitize.mjs";
const a = process.argv.slice(2), val = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
const file = process.env.SCRIM_PROMPTS; if (!file) { console.error("scrim: SCRIM_PROMPTS must point to a prompts JSON"); process.exit(64); }
const P = JSON.parse(fs.readFileSync(file, "utf8")).slice(0, Number(val("--limit", 1e9))), nerN = Number(val("--ner", 0)), savedNer = process.env.SCRIM_NER;
const v = new Vault(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "scrim-r-")), "v.json")), level = JSON.parse(fs.readFileSync(path.join(process.env.HOME, ".scrim/config.json"), "utf8")).level ?? 0;
const shape = (t) => t.replace(/[A-Z]/g, "A").replace(/[a-z]/g, "a").replace(/[0-9]/g, "9").slice(0, 20);
let altered = 0, n = 0, refused = 0; const cls = {}, shapes = {};
for (const [i, p] of P.entries()) { process.env.SCRIM_NER = i < nerN ? savedNer || "" : ""; let r; try { r = await sanitizePrompt(p.text, v, level); } catch { refused++; continue; } n++;
  if (r.spans.length) { altered++; for (const s of r.spans) { cls[s.cls] = (cls[s.cls] || 0) + 1; const k = s.cls + ":" + shape(p.text.slice(s.start, s.end)); shapes[k] = (shapes[k] || 0) + 1; } } }
console.log(`${n} real prompts, level ${level}, local model on first ${nerN}: ${altered} would be altered (${(100 * altered / n).toFixed(1)}%), ${refused} refused`);
console.log("by class:", JSON.stringify(cls)); console.log("top masked shapes (what is being flagged):"); for (const [k, c] of Object.entries(shapes).sort((x, y) => y[1] - x[1]).slice(0, 18)) console.log(`  ${String(c).padStart(5)}  ${k}`);
