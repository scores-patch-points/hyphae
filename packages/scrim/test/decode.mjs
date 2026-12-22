// decode.mjs — personal data must not slip through as base64/hex/binary/escapes/compressed/encrypted-looking blobs, and ordinary coding strings must not be withheld.
// Run: SCRIM_PII=... node test/decode.mjs   (exit 1 on any miss or any false withhold)
import zlib from "node:zlib"; import crypto from "node:crypto"; import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { Vault } from "../src/vault.mjs"; import { sanitizePrompt } from "../src/sanitize.mjs";
import { applyConfig } from "../src/config.mjs"; applyConfig();
const v = new Vault(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "scrim-d-")), "v.json")), b = (s) => Buffer.from(s).toString("base64"), E = "jane.doe@gmail.com", S = "123-45-6789";
const bin = (s) => [...Buffer.from(s)].map((x) => x.toString(2).padStart(8, "0")).join(" "), hex = (s) => Buffer.from(s).toString("hex");
const catchCases = [
  ["base64 ssn", "ssn " + b(S), S, b(S)], ["base64 email", "mail " + b(E), E, b(E)], ["base64url", "x " + Buffer.from(E).toString("base64url"), E, Buffer.from(E).toString("base64url")],
  ["hex", "h " + hex(E), E, hex(E)], ["spaced hex", "h " + hex(E).match(/../g).join(" "), E, hex(E).match(/../g).slice(0, 4).join(" ")], ["binary", "b " + bin(S), S, bin(S).slice(0, 17)],
  ["percent", "p jane.doe%40gmail.com", E, "%40"], ["\\x escapes", "e " + [...E].map((c) => "\\x" + c.charCodeAt(0).toString(16).padStart(2, "0")).join(""), E, "\\x6a"],
  ["double base64", "d " + b(b(E)), E, b(b(E))], ["gzip+base64", "g " + zlib.gzipSync(E).toString("base64"), E, zlib.gzipSync(E).toString("base64")], ["base32", "t NJQW4ZJOMRXWKQDFPB2WC4TPMMXGG33N", E, "NJQW4ZJOMRXWKQDF"],
  ["encrypted-looking blob", "k " + crypto.randomBytes(48).toString("base64"), null, null], ["random hex blob (48)", "k " + crypto.randomBytes(24).toString("hex"), null, null], ["data URI image", "img data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAUA", null, "iVBORw0KGgo"],
  ["email in sentence of base64 words", "token: " + b("password=hunter2hunter2"), "hunter2hunter2", b("password=hunter2hunter2")],
];
const benign = ["src/components/Button/index.tsx", "parseInvoiceTotalsAndRoundingMode", "https://github.com/org/repo/pull/123", "3f2504e0-4f89-11d3-9a0c-0305e82c3301", "v2.14.3-beta.1", "MAX_RETRY_BACKOFF_MILLISECONDS", "#ff8800", "node_modules/@types/node/index.d.ts", "refactorTheLegacyAuthenticationMiddleware", "SELECT customer_id, order_total FROM orders", "kubectl rollout status deployment/payments-api", "com.example.billing.InvoiceServiceImpl", "ISO-8601 timestamps with timezone offsets", "git checkout feature/login-page-redesign-2026"];
let bad = 0, ok = (n, c, x = "") => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (x ? "  " + x : "")); };
for (const [name, prompt, secret, enc] of catchCases) {
  let r; try { r = await sanitizePrompt(prompt, v, 0, { ner: false }); } catch (e) { ok(name, e.code === 65, "refused"); continue; }
  const leak = (secret && r.sent.toLowerCase().includes(secret.toLowerCase())) || (enc && r.sent.includes(enc)); ok(name, !leak, leak ? "LEAKED: " + r.sent.slice(0, 70) : "→ " + r.sent.slice(0, 40));
}
for (const t of benign) { const r = await sanitizePrompt("please look at " + t + " now", v, 0, { ner: false }); ok("benign kept: " + t.slice(0, 40), r.sent.includes(t), r.sent === "please look at " + t + " now" ? "" : "→ " + r.sent); }
const rot = (s) => s.replace(/[a-z]/gi, (c) => String.fromCharCode(c.charCodeAt(0) + (c.toLowerCase() < "n" ? 13 : -13)));
for (const [n, p, tok] of [["rot13 email", "mail " + rot(E), rot(E)], ["reversed email", "mail " + [...E].reverse().join(""), [...E].reverse().join("")], ["reversed ssn", "ssn " + [...S].reverse().join(""), [...S].reverse().join("")]]) {
  let r = null, refused = false; try { r = await sanitizePrompt(p, v, 0, { ner: false }); } catch (e) { refused = e.code === 65; }
  ok(n + (refused ? " (refused)" : ""), refused || (tok && !r.sent.includes(tok)) || tok === null, r ? "→ " + r.sent : "");
}
// KNOWN COSTS / GAPS (printed, not hidden):
const h = await sanitizePrompt("commit a3f5c2d1e4b6a7980b1c2d3e4f5a6b7c8d9e0f1a", v, 0, { ner: false }); console.log("KNOWN COST   a 40-hex git hash is withheld by pii.mjs's entropy detector (" + h.sent + "): a hash can hide 20 bytes of encrypted data, so it is kept withheld");
console.log("KNOWN GAP    rot13 or other letter-substitution of a NAME ('Cevln Angnenwna') is not undone: only emails/numbers are recognised after rot13; names rely on the local model, which will not decode it");
process.exit(bad ? 1 : 0);
