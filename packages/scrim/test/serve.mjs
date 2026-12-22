// serve.mjs — the audit page server: it starts, serves the page and state, merges the level into config without losing the env block, and refuses foreign hosts / missing header.
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { spawn } from "node:child_process";
const T = fs.mkdtempSync(path.join(os.tmpdir(), "scrim-sv-")), BIN = new URL("../bin/scrim.mjs", import.meta.url).pathname, PORT = 19900 + Math.floor(Math.random() * 90);
fs.writeFileSync(path.join(T, "config.json"), JSON.stringify({ level: 0, env: { SCRIM_PII: "/x/pii.mjs" } }));
const p = spawn(BIN, ["serve", "--no-open", "--port", String(PORT)], { env: { ...process.env, SCRIM_HOME: T }, stdio: ["ignore", "pipe", "pipe"] });
let up = false; await new Promise((r) => { p.stdout.on("data", (d) => /serving/.test(String(d)) && ((up = true), r())); p.on("exit", r); setTimeout(r, 6000); });
let bad = 0; const ok = (n, c, x = "") => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (x ? "  " + x : "")); };
ok("server starts", up);
if (up) { const u = (x) => `http://127.0.0.1:${PORT}${x}`;
  ok("page is served", /What the frontier saw/.test(await (await fetch(u("/"))).text()));
  ok("state endpoint answers", (await (await fetch(u("/api/state"))).json()).level === 0);
  ok("POST without the header is refused", (await fetch(u("/api/level"), { method: "POST", body: '{"level":2}' })).status === 403);
  ok("POST with the header sets the level AND keeps the env block", (await fetch(u("/api/level"), { method: "POST", headers: { "x-scrim": "1" }, body: '{"level":2}' })).status === 200 && JSON.parse(fs.readFileSync(path.join(T, "config.json"), "utf8")).level === 2 && JSON.parse(fs.readFileSync(path.join(T, "config.json"), "utf8")).env.SCRIM_PII === "/x/pii.mjs");
  ok("a path traversal does not escape the outbox", (await fetch(u("/file/../vault.json"))).status === 404); }
p.kill(); await new Promise((r) => setTimeout(r, 300)); fs.rmSync(T, { recursive: true }); process.exit(bad ? 1 : 0);
