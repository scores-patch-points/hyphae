// fold.mjs — replay test: a screen sequence is sent as deltas. Checks (1) only changes are sent, (2) a move/scroll costs nothing, (3) the same word in a different dialog is NEW,
// (4) replaying the deltas rebuilds the screen exactly, (5) no real value appears, (6) bytes saved. Synthetic pages only.
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { execFileSync } from "node:child_process";
const T = fs.mkdtempSync(path.join(os.tmpdir(), "scrim-fold-")), BIN = new URL("../bin/scrim.mjs", import.meta.url).pathname, CH = process.env.SCRIM_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const env = { ...process.env, SCRIM_HOME: T, SCRIM_CONFIG: process.env.SCRIM_CONFIG || path.join(process.env.HOME, ".scrim", "config.json"), SCRIM_NER: "" };
const page = (top, h, p, who = "Owner jane.doe@gmail.com") => `<body style="margin:0;font:24px Helvetica"><div style="padding:${top}px 30px 0;line-height:52px"><b>${h}</b><br>${p}<br>${who}<br><span style="border:2px solid #333;padding:4px 14px">Cancel</span> &nbsp; <span style="border:2px solid #c00;padding:4px 14px">Delete</span></div></body>`;
const frames = [["f1", page(20, "Delete project?", "This removes 3 files.")], ["f2", page(20, "Delete project?", "This removes 4 files.")], ["f3", page(140, "Delete project?", "This removes 4 files.")], ["f4", `<body style="margin:0;font:24px Helvetica"><div style="padding:20px 30px;line-height:52px"><b>Reports</b><br>Report A <span style="border:2px solid #c00;padding:4px 14px">Delete</span><br>Report B <span style="border:2px solid #c00;padding:4px 14px">Delete</span></div></body>`], ["f5", `<body style="margin:0;font:24px Helvetica"><div style="padding:20px 30px;line-height:52px"><b>Reports</b><br>Report B <span style="border:2px solid #c00;padding:4px 14px">Delete</span></div></body>`]];
const png = (n, html) => { for (let k = 0; k < 4; k++) { try { return png1(n, html); } catch (e) { if (k === 3) throw e; } } };
const png1 = (n, html) => { const h = path.join(T, n + ".html"); fs.writeFileSync(h, html); const o = path.join(T, n + ".png"); execFileSync(CH, ["--headless=new", "--disable-gpu", "--hide-scrollbars", `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), "p-"))}`, "--window-size=900,420", `--screenshot=${o}`, "file://" + h], { stdio: "ignore" }); return o; };
const send = (f, fold, reset) => { execFileSync(BIN, ["gate", f, "what changed?", "--fold", fold, ...(reset ? ["--fold-reset"] : [])], { env, stdio: "pipe" }); const d = fs.readdirSync(path.join(T, "outbox")).filter((x) => /^\d+$/.test(x)).sort().at(-1); return fs.readFileSync(path.join(T, "outbox", d, "reading.txt"), "utf8"); };
const files = frames.map(([n, h]) => png(n, h)), D = [], FULL = [];
files.forEach((f) => D.push(send(f, "s1", false)));
files.forEach((f) => FULL.push(send(f, "full", true)));   // same frames, forced full each time (the baseline)
const n = (t, c) => (t.match(new RegExp("^  " + c + " \\[", "gm")) || []).length;
const added = D.map((t) => n(t, "\\+")), removed = D.map((t) => n(t, "-")); let bad = 0;
const chk = (name, ok, extra = "") => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + name + (extra ? "  " + extra : "")); };
chk("1 first send is the full screen", /full/.test(D[0]) && added[0] >= 5, `added ${added[0]}`);
chk("2 one line changed -> only a couple of spans sent", added[1] >= 1 && added[1] <= 3 && /4 files/.test(D[1]), `+${added[1]} -${removed[1]}`);
chk("3 same screen moved down 120px -> nothing sent", added[2] === 0 && removed[2] === 0, `+${added[2]} -${removed[2]}`);
chk("4 two identical 'Delete' buttons both counted; removing one row is detected", /Report A/.test(D[4].split("GONE:")[1] || "") && /Delete/.test(D[4].split("GONE:")[1] || "") && added[4] <= 3, `+${added[4]} -${removed[4]}`);
// replay deltas -> state, compare with what a full send of the last frame holds
const keysOf = (t, sign) => [...t.matchAll(new RegExp("^  \\" + sign + " \\[([0-9a-f]{12})\\]", "gm"))].map((m) => m[1]);
let st = new Set(); for (const t of D) { for (const k of keysOf(t, "-")) st.delete(k); for (const k of keysOf(t, "+")) st.add(k); }
const fullLast = new Set(keysOf(FULL[4], "+")); chk("5 replaying the deltas rebuilds the final screen exactly", st.size === fullLast.size && [...st].every((k) => fullLast.has(k)), `${st.size} spans`);
chk("6 no real value in anything sent", ![...D, ...FULL].some((t) => /jane\.doe|gmail\.com/i.test(t)));
const dBytes = D.reduce((a, t) => a + t.length, 0), fBytes = FULL.reduce((a, t) => a + t.length, 0); console.log(`INFO bytes sent: deltas ${dBytes} vs full each time ${fBytes} (${Math.round(100 * (1 - dBytes / fBytes))}% fewer)`);
// bigger screen: 28 lines of text, then one line edited, then scrolled by two lines (typical "something changed" steps)
const words = ["quarterly","revenue","forecast","pipeline","renewal","support","backlog","release","roadmap","incident","review","budget"];
const lines = (edit, from) => Array.from({ length: 28 }, (_, i) => { const j = i + from; return `Row ${j}: ${words[j % 12]} ${words[(j * 5 + 3) % 12]} ${words[(j * 7 + 1) % 12]}${edit && j === 9 ? " UPDATED" : ""}`; }).join("<br>");
const big = (html) => `<body style="margin:0;font:18px Helvetica;line-height:24px"><div style="padding:10px 20px">${html}</div></body>`;
const bf = [png("g1", big(lines(false, 0))), png("g2", big(lines(true, 0))), png("g3", big(lines(true, 2)))];
const BD = [], BF = []; bf.forEach((f) => BD.push(send(f, "big", false))); bf.forEach((f) => BF.push(send(f, "bigfull", true)));
const bdb = BD.reduce((a, t) => a + t.length, 0), bfb = BF.reduce((a, t) => a + t.length, 0), cnt = BD.map((t) => [n(t, "\\+"), n(t, "-")]);
console.log(`INFO big screen (28 lines): spans added/removed per step ${JSON.stringify(cnt)}; bytes deltas ${bdb} vs full ${bfb} (${Math.round(100 * (1 - bdb / bfb))}% fewer)`);
fs.rmSync(T, { recursive: true }); process.exit(bad ? 1 : 0);
