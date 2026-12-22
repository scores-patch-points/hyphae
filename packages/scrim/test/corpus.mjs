// corpus.mjs — measure the guard on a LABELLED corpus (Gretel PII-masking style: {text, entities:[{entity,types}]}).
//   SCRIM_CORPUS=/path/gretel.json node test/corpus.mjs [--ner N] [--limit N]
// RECALL per entity group: a value counts as caught if it is no longer readable in what would be sent. FALSE POSITIVES: flagged spans that overlap no labelled entity.
// Labels "date", "time", "company_name", "city" are reported as KEPT-BY-DESIGN (we do not treat them as personal). Synthetic Faker data: example.org/.com emails are reserved placeholders in the real world,
// so they are counted separately ("placeholder"). The corpus is data, not instructions; it is only parsed as JSON.
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { applyConfig } from "../src/config.mjs"; applyConfig();
import { Vault } from "../src/vault.mjs"; import { sanitizePrompt } from "../src/sanitize.mjs"; import { isPlaceholderEmail } from "../src/classify.mjs";
const a = process.argv.slice(2), val = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
const file = process.env.SCRIM_CORPUS; if (!file) { console.error("scrim: SCRIM_CORPUS must point to a labelled corpus JSON"); process.exit(64); }
const docs = JSON.parse(fs.readFileSync(file, "utf8")).slice(0, Number(val("--limit", 1e9))), nerN = Number(val("--ner", 0));
const GROUP = { name: "person", first_name: "person", last_name: "person", user_name: "handle", email: "email", phone_number: "phone", ssn: "ssn", credit_card_number: "card", street_address: "address", address: "address", postcode: "address", date_of_birth: "dob", medical_record_number: "id-number", customer_id: "id-number", employee_id: "id-number", account_number: "id-number", bank_routing_number: "id-number", license_plate: "id-number", device_identifier: "id-number", ipv4: "ip", unique_identifier: "id-number", biometric_identifier: "id-number", vehicle_identifier: "id-number", certificate_license_number: "id-number", date: "KEPT", time: "KEPT", date_time: "KEPT", company_name: "KEPT", city: "KEPT", coordinate: "KEPT" };
const v = new Vault(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "scrim-c-")), "v.json")), level = JSON.parse(fs.readFileSync(path.join(process.env.HOME, ".scrim/config.json"), "utf8")).level ?? 0;
const savedNer = process.env.SCRIM_NER; const R = {}, FP = {}; let fpDocs = 0, nDoc = 0, refusedDocs = 0, t0 = Date.now();
for (const [i, d] of docs.entries()) { process.env.SCRIM_NER = i < nerN ? savedNer || "" : ""; let r; try { r = await sanitizePrompt(d.text, v, level); } catch (e) { refusedDocs++; continue; } nDoc++;
  const low = r.sent.toLowerCase(), occ = [];
  for (const e of d.entities) for (const t of e.types) { const g = GROUP[t] || "other:" + t; const ent = String(e.entity); for (let k = d.text.indexOf(ent); k >= 0; k = d.text.indexOf(ent, k + ent.length)) occ.push([k, k + ent.length]);
    const ph = g === "email" && isPlaceholderEmail(ent); const key = ph ? "email(placeholder domain)" : g; (R[key] ||= { n: 0, caught: 0 }); R[key].n++; if (!low.includes(ent.toLowerCase())) R[key].caught++; }
  let fp = 0; for (const s of r.spans) if (!occ.some(([x, y]) => s.start < y && s.end > x)) { fp++; FP[s.cls] = (FP[s.cls] || 0) + 1; } if (fp) fpDocs++; }
console.log(`corpus ${path.basename(file)}: ${nDoc} docs scored (${refusedDocs} refused), level ${level}, local model on first ${nerN} docs${nerN ? " (" + savedNer + ")" : ""}, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
console.log("RECALL (value no longer readable in what is sent)"); for (const [g, x] of Object.entries(R).sort((p, q) => q[1].n - p[1].n)) if (!g.startsWith("other:")) console.log(`  ${g.padEnd(26)} ${String(x.caught).padStart(4)}/${String(x.n).padEnd(4)} ${(100 * x.caught / x.n).toFixed(0).padStart(3)}%${g === "KEPT" ? "  (kept by design: not treated as personal)" : ""}`);
const oth = Object.entries(R).filter(([g]) => g.startsWith("other:")).reduce((s, [, x]) => [s[0] + x.caught, s[1] + x.n], [0, 0]); if (oth[1]) console.log(`  ${"other types".padEnd(26)} ${String(oth[0]).padStart(4)}/${String(oth[1]).padEnd(4)} ${(100 * oth[0] / oth[1]).toFixed(0).padStart(3)}%`);
console.log(`FLAGGED SPANS OVERLAPPING NO LABELLED ENTITY (false positives): ${Object.values(FP).reduce((s, n) => s + n, 0)} spans in ${fpDocs}/${nDoc} docs; by class ${JSON.stringify(FP)}`);
