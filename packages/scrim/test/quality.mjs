// quality.mjs — does a model answer as well from folded deltas as from full screens? Synthetic ticket screen, 4 steps, questions with known answers.
// Arms: FULL (whole current screen), FOLD (all deltas so far, as a conversation), LAST-ONLY (just the latest delta: the failure case, shown for contrast). Local Ollama only. Scores by substring; temperature 0.
// Run: SCRIM_QA_MODEL=qwen2.5:7b node test/quality.mjs      (small: 10 questions x 3 arms; indicative, not a benchmark)
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { execFileSync } from "node:child_process";
const MODEL = process.env.SCRIM_QA_MODEL || "qwen2.5:7b", OLL = "http://127.0.0.1:11434";
const T = fs.mkdtempSync(path.join(os.tmpdir(), "scrim-q-")), BIN = new URL("../bin/scrim.mjs", import.meta.url).pathname, CH = process.env.SCRIM_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const env = { ...process.env, SCRIM_HOME: T, SCRIM_CONFIG: process.env.SCRIM_CONFIG || path.join(process.env.HOME, ".scrim", "config.json"), SCRIM_NER: "" };
const TICKETS = [["T-101", "Login page crashes on Safari"], ["T-102", "Export to CSV is slow"], ["T-103", "Password reset email missing"], ["T-104", "Dark mode flickers"], ["T-105", "Invoice totals are rounded wrong"], ["T-106", "Search ignores accents"], ["T-107", "Avatar upload fails over 5MB"], ["T-108", "Timezone shown in UTC only"]];
const status = { "T-101": "Open", "T-102": "Open", "T-103": "Open", "T-104": "Open", "T-105": "Open", "T-106": "Open", "T-107": "Open", "T-108": "Open" };
const screen = (from, banner) => `<body style="margin:0;font:22px Helvetica;line-height:44px"><div style="padding:10px 24px">${banner ? `<b>NOTICE: ${banner}</b><br>` : ""}<b>Tickets</b><br>${TICKETS.slice(from, from + 6).map(([id, t]) => `${id} ${t} - ${status[id]}`).join("<br>")}</div></body>`;
const steps = [
  { html: () => screen(0, ""), qs: [["What is the status of T-102?", "open"], ["What is the title of T-104?", "dark mode"]] },
  { pre: () => { status["T-103"] = "Closed"; }, html: () => screen(0, ""), qs: [["What is the status of T-103?", "closed"], ["Which ticket is closed?", "t-103"]] },
  { html: () => screen(2, ""), qs: [["Is ticket T-101 visible on the screen? Answer yes or no.", "no"], ["What is the title of T-108?", "timezone"], ["What is the status of T-106?", "open"]] },
  { pre: () => { status["T-105"] = "Blocked"; }, html: () => screen(2, "Maintenance at 5pm"), qs: [["What is the status of T-105?", "blocked"], ["What does the notice say?", "maintenance at 5pm"], ["What is the status of T-107?", "open"], ["What is the title of T-106?", "search"], ["Which tickets that are visible now are not Open? Name the ticket ids.", "t-103"]] },
];
const png = (n, html) => { for (let k = 0; k < 4; k++) { try { return png1(n, html); } catch (e) { if (k === 3) throw e; } } };
const png1 = (n, html) => { const h = path.join(T, n + ".html"); fs.writeFileSync(h, html); const o = path.join(T, n + ".png"); execFileSync(CH, ["--headless=new", "--disable-gpu", "--hide-scrollbars", `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), "p-"))}`, "--window-size=900,420", `--screenshot=${o}`, "file://" + h], { stdio: "ignore" }); return o; };
const send = (f, fold, reset) => { execFileSync(BIN, ["gate", f, "x", "--fold", fold, ...(reset ? ["--fold-reset"] : [])], { env, stdio: "pipe" }); const d = fs.readdirSync(path.join(T, "outbox")).filter((x) => /^\d+$/.test(x)).sort().at(-1); return fs.readFileSync(path.join(T, "outbox", d, "reading.txt"), "utf8"); };
const chat = async (messages) => { const r = await fetch(OLL + "/api/chat", { method: "POST", body: JSON.stringify({ model: MODEL, stream: false, options: { temperature: 0 }, messages }) }); return (await r.json()).message.content; };
const SYS = "You see a user's screen only through the text messages below. Answer the question about the CURRENT screen in a few words.";
const deltas = [], fulls = [];
for (const s of steps) { s.pre?.(); const f = png("s" + deltas.length, s.html()); deltas.push(send(f, "fold", false)); fulls.push(send(f, "full", true)); }
if (process.env.QA_DUMP) { deltas.forEach((d, i) => console.log(`--- DELTA ${i + 1}\n${d}`)); console.log(`--- FULL 2\n${fulls[1]}\n--- FULL 3\n${fulls[2]}`); fs.rmSync(T, { recursive: true }); process.exit(0); }
const score = { FULL: 0, FOLD: 0, "LAST-ONLY": 0 }; let nq = 0; const tok = { FULL: 0, FOLD: 0, "LAST-ONLY": 0 };
for (let i = 0; i < steps.length; i++) for (const [q, want] of steps[i].qs) {
  nq++;
  const arms = { FULL: [{ role: "system", content: SYS }, { role: "user", content: fulls[i] + "\nQuestion: " + q }],
    FOLD: [{ role: "system", content: SYS }, ...deltas.slice(0, i + 1).flatMap((d, k) => (k < i ? [{ role: "user", content: d }, { role: "assistant", content: "Noted." }] : [{ role: "user", content: d + "\nQuestion: " + q }]))],
    "LAST-ONLY": [{ role: "system", content: SYS }, { role: "user", content: deltas[i] + "\nQuestion: " + q }] };
  const row = [q.slice(0, 44).padEnd(44)];
  for (const [a, m] of Object.entries(arms)) { const ans = await chat(m); const ok = ans.toLowerCase().includes(want); if (ok) score[a]++; tok[a] += m.reduce((n, x) => n + x.content.length, 0); row.push(`${a}:${ok ? "ok" : "MISS"}`); }
  console.log(`step${i + 1} ${row.join("  ")}`);
}
const stepCost = { FULL: fulls.reduce((a, t) => a + t.length, 0), FOLD: deltas.reduce((a, t) => a + t.length, 0), "LAST-ONLY": deltas.reduce((a, t) => a + t.length, 0) };
console.log(`\nmodel ${MODEL}; ${nq} questions; screen text sent over ${steps.length} steps: full ${stepCost.FULL} chars vs folded ${stepCost.FOLD} chars`); for (const a of Object.keys(score)) console.log(`${a.padEnd(10)} ${score[a]}/${nq}`);
fs.rmSync(T, { recursive: true });
