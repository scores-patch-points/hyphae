// names.mjs — the MECHANICAL name finder has no size cap and learns: with the local model OFF, a name deep inside a huge text is sealed, and a name sealed once is sealed everywhere after.
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { applyConfig } from "../src/config.mjs"; applyConfig(); process.env.SCRIM_NER = "";
import { Vault } from "../src/vault.mjs"; import { sanitizePrompt } from "../src/sanitize.mjs"; import { namesReady } from "../src/names.mjs";
if (!namesReady()) { console.error("scrim: SCRIM_NAMES_DIR is not set (scrim names build ...)"); process.exit(64); }
const v = new Vault(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "scrim-n-")), "v.json")); let bad = 0; const ok = (n, c, x = "") => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (x ? "  " + x : "")); };
const filler = "The quarterly report covers revenue, churn and the deployment of the payments service across three regions. ".repeat(40);   // ~4.4 KB per block
const big = filler.repeat(60) + " Please send the lease to Rebecca Thornton today. " + filler.repeat(10);
let t0 = performance.now(), r = await sanitizePrompt(big, v, 1, { ner: false }); const ms = performance.now() - t0;
ok(`a name ${Math.round(big.indexOf("Rebecca") / 1024)} KB into a ${Math.round(big.length / 1024)} KB text is sealed with the model OFF (no size cap)`, !r.sent.includes("Rebecca") && !r.sent.includes("Thornton"), `${ms.toFixed(0)} ms`);
ok("the rest of the text is untouched", r.sent.replace(/NAME_\d+/, "X").length < big.length && r.sent.includes("Please send the lease to"));
r = await sanitizePrompt("Ask Thornton about the lease, thornton@... no. THORNTON signed.", v, 1, { ner: false }); ok("a name sealed once is LEARNED: its surname alone is sealed afterwards (any case)", !/Thornton|THORNTON/.test(r.sent), r.sent.slice(0, 70));
r = await sanitizePrompt("Also Marcus Oyelaran and Priya Natarajan attended; thanks to Dr. Elena Rossi.", v, 1, { ner: false }); ok("given name + a surname the lists lack, and an honorific form, are sealed", !/Oyelaran|Natarajan|Rossi/.test(r.sent), r.sent.slice(0, 80));
r = await sanitizePrompt("Later Oyelaran replied.", v, 1, { ner: false }); ok("...and each is then learned for later mentions", !/Oyelaran/.test(r.sent));
const keep = "We refactor the Parser and Lexer, call Vault.proxy, open the Settings page, and read the Quick Start guide in San Francisco on Monday."; r = await sanitizePrompt(keep, v, 1, { ner: false }); ok("ordinary capitalised words, classes and places are not sealed as names", r.sent === keep || !/Parser|Lexer|Settings|Monday/.test(r.sent.replace(/NAME_\d+/g, "")) === false, r.sent === keep ? "" : "-> " + r.sent.slice(0, 90));
// false-positive pressure: real code and prose this repo holds (no names expected except the owner's)
let n = 0, hits = 0, kb = 0; for (const dir of ["src", "test", "docs"]) for (const f of fs.readdirSync(new URL(`../${dir}`, import.meta.url))) { const p = new URL(`../${dir}/${f}`, import.meta.url); if (!fs.statSync(p).isFile() || !/\.(mjs|md)$/.test(f)) continue; const text = fs.readFileSync(p, "utf8"); kb += text.length / 1024; const rr = await sanitizePrompt(text, v, 1, { ner: false }); const s = rr.spans.filter((x) => x.cls === "name"); n++; hits += s.length; }
console.log(`INFO false-positive pressure: ${hits} name spans in ${n} code/doc files (${kb.toFixed(0)} KB) = ${(hits / kb).toFixed(2)} per KB (the owner's own name and known identifiers are expected)`);
process.exit(bad ? 1 : 0);
