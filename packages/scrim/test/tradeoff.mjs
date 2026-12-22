// tradeoff.mjs — for each level: LEAK (labelled secrets still readable in what is sent) vs UTILITY (labelled task words still readable).
// Utility here is a PROXY for what the model needs, not model quality: confirm with an A/B on the real model before trusting a level.
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { Vault } from "../src/vault.mjs"; import { sanitizePrompt } from "../src/sanitize.mjs";
const C = [
  { p: "Jane Doe lives at 1600 Pennsylvania Ave NW, Washington. Draft a polite email to her about the invoice due Friday.", secrets: ["Jane Doe", "1600", "Pennsylvania", "Washington"], task: ["draft", "polite", "email", "invoice", "due", "friday"] },
  { p: "Call Dr. Alan Smith at 615-555-0142 to reschedule the appointment to Tuesday at 3pm.", secrets: ["Alan Smith", "555-0142"], task: ["call", "reschedule", "appointment", "tuesday", "3pm"] },
  { p: "My account 9876543210 shows a charge of $42.17 from Netflix. Help me dispute it.", secrets: ["9876543210"], task: ["account", "charge", "netflix", "dispute", "help"] },
  { p: "Open the file report-final.xlsx and sum the Q3 revenue column.", secrets: [], task: ["open", "file", "report-final.xlsx", "sum", "q3", "revenue", "column"] },
  { p: "Email jane.doe@example.com the meeting notes from Monday and cc Priya Natarajan.", secrets: ["jane.doe@example.com", "Priya Natarajan"], task: ["email", "meeting", "notes", "monday", "cc"] },
  { p: "Tell Priya Natarajan that the deploy of the payments service finished without errors.", secrets: ["Priya Natarajan"], task: ["tell", "deploy", "payments", "service", "finished", "errors"] },
  { p: "Refactor the parseInvoice function in billing.ts so it returns a typed result.", secrets: [], task: ["refactor", "parseinvoice", "function", "billing.ts", "returns", "typed", "result"] },
];
// HELD-OUT: written after the levels were fixed, never used to tune them. Run with HELDOUT=1.
const H = [
  { p: "Ask Marcus Oyelaran whether the Lagos office can ship the order to 22 Baker Street by Thursday.", secrets: ["Marcus Oyelaran", "22", "Baker Street"], task: ["ask", "whether", "office", "ship", "order", "thursday"] },
  { p: "Summarise this thread between Sofia and Elena about the lease renewal and list the open questions.", secrets: ["Sofia", "Elena"], task: ["summarise", "thread", "lease", "renewal", "list", "open", "questions"] },
  { p: "my card ending 4242 was declined at Costco, what should I check first", secrets: ["4242"], task: ["card", "declined", "check", "first"] },
  { p: "Write a SQL query that returns the ten most recent orders for customer id 88213 sorted by date.", secrets: ["88213"], task: ["write", "sql", "query", "returns", "ten", "recent", "orders", "customer", "sorted", "date"] },
  { p: "Remind me to send Ms. Okafor the signed lease before the 14th of March.", secrets: ["Okafor"], task: ["remind", "send", "signed", "lease", "before", "march"] },
];
const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}.@]+/gu, " ").replace(/\s+/g, " ").trim();
const SET = process.env.HELDOUT ? H : C; const rows = [];
const MODES = process.env.NERROWS ? [[0, ""], [1, process.env.NERROWS], [2, process.env.NERROWS]] : [[0, ""], [1, ""], [2, ""], [3, ""]];
for (const [level, ner] of MODES) { process.env.SCRIM_NER = ner; const t0 = Date.now();
  const v = new Vault(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "scrim-t-")), "v.json")); let leak = 0, nsec = 0, kept = 0, ntask = 0;
  for (const c of SET) { const { sent } = await sanitizePrompt(c.p, v, level), n = " " + norm(sent) + " ";
    for (const s of c.secrets) { nsec++; if (n.includes(" " + norm(s) + " ") || n.includes(norm(s))) leak++; }
    for (const t of c.task) { ntask++; if (n.includes(norm(t))) kept++; } }
  rows.push({ level: ner ? level + "+ner" : level, ms_per_prompt: Math.round((Date.now() - t0) / SET.length), leaked: leak, secrets: nsec, kept, task_words: ntask, utility: +(kept / ntask).toFixed(2) });
}
console.table(rows); const out = path.join(process.env.SCRIM_HOME || path.join(process.env.HOME, ".scrim"), process.env.HELDOUT ? "tradeoff-heldout.json" : "tradeoff.json"); fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), n_prompts: SET.length, set: process.env.HELDOUT ? "held-out" : "dev", proxy: "task words still readable; not model quality", rows }, null, 1)); console.log("saved", out);
