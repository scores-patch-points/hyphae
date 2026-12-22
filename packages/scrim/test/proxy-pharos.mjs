// proxy-pharos.mjs — the gateway writes a scrim.seal entry per sealed request and a scrim.being per new name alias, and the log never holds a real value.
import http from "node:http"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import crypto from "node:crypto"; import { spawn } from "node:child_process";
const LIB = process.env.PHAROS_LIB; if (!LIB) { console.error("scrim: PHAROS_LIB must be set"); process.exit(64); }
const T = fs.mkdtempSync(path.join(os.tmpdir(), "scrim-pp-")), HOME_ = path.join(T, "home"), LOG = path.join(T, "log"), BIN = new URL("../bin/scrim.mjs", import.meta.url).pathname; fs.mkdirSync(HOME_, { recursive: true });
fs.writeFileSync(path.join(HOME_, "pharos.json"), JSON.stringify({ v: 1, kind: "pharos-pointer", lib: path.resolve(LIB), sha256: crypto.createHash("sha256").update(fs.readFileSync(LIB)).digest("hex") })); fs.writeFileSync(path.join(HOME_, "known.txt"), "zebracorn\n");
const up = http.createServer((q, r) => { q.resume(); q.on("end", () => r.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ id: "m", type: "message", role: "assistant", content: [{ type: "text", text: "ok" }] }))); });
await new Promise((r) => up.listen(0, "127.0.0.1", r)); const PX = 19400 + Math.floor(Math.random() * 400);
const px = spawn(BIN, ["proxy", "--port", String(PX), "--upstream", `http://127.0.0.1:${up.address().port}`], { env: { ...process.env, SCRIM_HOME: HOME_, PHAROS: LOG, SCRIM_CONFIG: process.env.SCRIM_CONFIG || path.join(process.env.HOME, ".scrim", "config.json"), SCRIM_NER: "" }, stdio: ["ignore", "pipe", "pipe"] });
await new Promise((r) => px.stdout.on("data", (d) => /gateway on/.test(String(d)) && r()));
await (await fetch(`http://127.0.0.1:${PX}/v1/messages`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: "m", max_tokens: 5, messages: [{ role: "user", content: "mail jane.doe@gmail.com and ask zebracorn about it" }] }) })).text();
await new Promise((r) => setTimeout(r, 2500)); px.kill(); up.close();
const { openDoor } = await import("../src/pharos.mjs"); process.env.SCRIM_HOME = HOME_; process.env.PHAROS = LOG; const d = await openDoor();
let bad = 0; const ok = (n, c, x = "") => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (x ? "  " + x : "")); };
const seal = (d.fold({ kind: "scrim.seal" }) || []), being = (d.fold({ kind: "scrim.being" }) || []);
ok("one scrim.seal entry for the request, with alias classes and counts", seal.length === 1 && seal[0].body.sealed >= 2 && seal[0].body.classes.EMAIL >= 1 || (seal[0] && Object.keys(seal[0].body.classes || {}).length >= 1), JSON.stringify(seal[0]?.body?.classes));
ok("a scrim.being entry for the new name alias (alias id only)", being.length >= 1 && /^alias:NAME_\d+$/.test(being[0].addr), being[0]?.addr);
const dec = (d.fold({ kind: "scrim.decision" }) || []);
ok("one scrim.decision entry (REC·Figure) lands the verdicts, with states and sources, and no value", dec.length === 1 && dec[0].cell === "REC·Figure" && dec[0].body.sealed >= 2 && Object.keys(dec[0].body.by_state).length >= 1 && /port|Penelope/.test(dec[0].body.judge) && !JSON.stringify(dec[0].body).includes("jane.doe"), JSON.stringify(dec[0]?.body?.by_state) + " " + JSON.stringify(dec[0]?.body?.by_sources));
const bytes = fs.readdirSync(LOG).filter((f) => f.endsWith(".phr")).map((f) => fs.readFileSync(path.join(LOG, f)).toString("latin1")).join("");
ok("the log's bytes hold no real value (email, known name)", !bytes.includes("jane.doe") && !bytes.includes("zebracorn"));
ok("written by writer scrim only", fs.readdirSync(LOG).filter((f) => f.endsWith(".phr")).every((f) => f === "scrim.phr"));
fs.rmSync(T, { recursive: true }); process.exit(bad ? 1 : 0);
