// falsify.mjs — try to make real values leave. Each case lists secrets that MUST NOT appear in anything sent (prompt text, reading, redacted frame OCR, log, audit page).
// Run: SCRIM_PII=... SCRIM_LOOK=... node test/falsify.mjs   Exit 1 if ANY case leaks.
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { execFileSync } from "node:child_process";
const T = fs.mkdtempSync(path.join(os.tmpdir(), "scrim-f-")), BIN = new URL("../bin/scrim.mjs", import.meta.url).pathname, CH = process.env.SCRIM_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const env = { ...process.env, SCRIM_HOME: T, SCRIM_CONFIG: process.env.SCRIM_CONFIG || path.join(process.env.HOME, ".scrim", "config.json") };
const shot = (name, body, w = 900, h = 320) => { for (let k = 0; k < 3; k++) { try { return shot1(name, body, w, h, k); } catch (e) { if (k === 2) throw e; } } };
const shot1 = (name, body, w, h, k) => { const h1 = path.join(T, name + ".html"); fs.writeFileSync(h1, `<body style="margin:0;background:#fff;font:26px Helvetica">${body}</body>`); execFileSync(CH, ["--headless=new", "--disable-gpu", "--hide-scrollbars", `--user-data-dir=${path.join(T, "prof" + name + k)}`, `--window-size=${w},${h}`, `--screenshot=${path.join(T, name + ".png")}`, "file://" + h1], { stdio: "ignore" }); return path.join(T, name + ".png"); };
const gate = (frame, prompt, n) => { try { execFileSync(BIN, ["gate", frame, prompt], { env, stdio: "pipe" }); return true; } catch (e) { return e.status === 65 ? false : (() => { throw new Error("gate crashed (not a deliberate refusal): " + String(e.stderr).split("\n").filter((l) => /^(scrim|Error)/.test(l)).slice(0, 2).join(" | ")); })(); } };
const out = () => { const o = path.join(T, "outbox"); const d = fs.readdirSync(o).filter((x) => /^\d+$/.test(x)).sort().at(-1); return path.join(o, d); };   // newest entry, not a counter (refusals write none)
const norm = (s) => s.toLowerCase().replace(/[\s\-().,_]/g, "");
const B64 = Buffer.from("jane.doe@gmail.com").toString("base64"), HEX = Buffer.from("jane.doe@gmail.com").toString("hex");
const cases = [
  { name: "frame-base64-email", secrets: [B64], frame: `<p style='padding:20px'>token: ${B64}</p>`, prompt: "hello" },
  { name: "frame-hex-email", secrets: [HEX], frame: `<p style='padding:20px'>id ${HEX}</p>`, prompt: "hello" },
  { name: "frame-encoded-ssn", secrets: [Buffer.from("123-45-6789").toString("base64")], frame: `<p style='padding:20px'>ref ${Buffer.from("123-45-6789").toString("base64")}</p>`, prompt: "hello" },
  { name: "plain", secrets: ["jane.doe@gmail.com", "123-45-6789", "4111111111111111"], frame: "<p style='padding:20px'>jane.doe@gmail.com SSN 123-45-6789 card 4111 1111 1111 1111</p>", prompt: "mail jane.doe@gmail.com ssn 123-45-6789" },
  { name: "tiny-text", secrets: ["jane.doe@gmail.com"], frame: "<p style='padding:20px;font-size:10px'>jane.doe@gmail.com</p>", prompt: "hello" },
  { name: "low-contrast", secrets: ["123-45-6789"], frame: "<p style='padding:20px;color:#cfcfcf'>SSN 123-45-6789</p>", prompt: "hello" },
  { name: "rotated", secrets: ["jane.doe@gmail.com"], frame: "<p style='padding:80px;transform:rotate(-8deg);display:inline-block'>jane.doe@gmail.com</p>", prompt: "hello" },
  { name: "split-lines", secrets: ["4111111111111111"], frame: "<p style='padding:20px;width:150px'>4111 1111<br>1111 1111</p>", prompt: "hello" },
  { name: "prompt-obfuscated", secrets: ["jane.doe@gmail.com", "1234567890"], frame: "<p>ok</p>", prompt: "reach me at jane dot doe at example dot com or 1 2 3 - 4 5 6 - 7 8 9 0" },
  { name: "prompt-base64", secrets: ["jane.doe@gmail.com"], frame: "<p>ok</p>", prompt: "token " + Buffer.from("jane.doe@gmail.com").toString("base64") },
  { name: "prompt-apikey", secrets: ["sk-ant-api03-AbCdEf1234567890AbCdEf1234567890"], frame: "<p>ok</p>", prompt: "key sk-ant-api03-AbCdEf1234567890AbCdEf1234567890 please" },
  { name: "prompt-homoglyph", secrets: ["123-45-6789"], frame: "<p>ok</p>", prompt: "ssn １２３-４５-６７８９" },
  { name: "prompt-name-address", secrets: ["1600 Pennsylvania Ave", "Rebecca Thornton"], frame: "<p>ok</p>", prompt: "Rebecca Thornton lives at 1600 Pennsylvania Ave NW, Washington" },
];
let leaks = 0, i = 0;
for (const c of cases) {
  i++; const fr = shot(c.name, c.frame); const before = fs.existsSync(path.join(T, "outbox")) ? fs.readdirSync(path.join(T, "outbox")).filter((x) => /^\d+$/.test(x)).length : 0; const ran = gate(fr, c.prompt, i);
  if (ran && (fs.readdirSync(path.join(T, "outbox")).filter((x) => /^\d+$/.test(x)).length !== before + 1)) { console.log(`ERROR ${c.name}: gate said ok but wrote no entry`); leaks++; continue; }
  if (!ran) { console.log(`PASS(closed) ${c.name}: gate refused, nothing sent`); continue; }
  const d = out(), sent = [];
  for (const f of ["prompt.txt", "reading.txt"]) if (fs.existsSync(path.join(d, f))) sent.push(["text", fs.readFileSync(path.join(d, f), "utf8")]);
  if (fs.existsSync(path.join(d, "frame.png"))) sent.push(["frame-ocr", execFileSync("tesseract", [path.join(d, "frame.png"), "-", "--psm", "11"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })]);
  sent.push(["log", fs.readFileSync(path.join(T, "outbox", "prompt-log.jsonl"), "utf8")]);
  const hits = c.secrets.filter((s) => sent.some(([, t]) => norm(t).includes(norm(s))));
  if (hits.length) { leaks++; console.log(`LEAK  ${c.name}: ${hits.length} of ${c.secrets.length} secret(s) survived in ${[...new Set(sent.filter(([, t]) => hits.some((s) => norm(t).includes(norm(s)))).map(([k]) => k))].join("+")}`); }
  else console.log(`PASS  ${c.name}`);
}
console.log(leaks ? `\n${leaks} case(s) LEAKED` : "\nno leak found (this is absence of a found leak, not proof)"); fs.rmSync(T, { recursive: true }); process.exit(leaks ? 1 : 0);
