#!/usr/bin/env node
import path from "node:path"; import { fileURLToPath } from "node:url"; import { spawnSync } from "node:child_process"; import fs from "node:fs";
const S = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src"); const [cmd, ...rest] = process.argv.slice(2);
const run = (f, args) => { const r = spawnSync("node", [path.join(S, f), ...args], { stdio: "inherit" }); process.exit(r.status ?? 1); };
// long-running servers: a child we can stop. Signals are forwarded and the child dies with the launcher (spawnSync would have left it orphaned on SIGTERM).
import { spawn } from "node:child_process";
const serve = (f, args) => { const c = spawn("node", [path.join(S, f), ...args], { stdio: "inherit" }); for (const sg of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sg, () => c.kill("SIGTERM")); process.on("exit", () => { try { c.kill("SIGTERM"); } catch {} }); c.on("exit", (code) => process.exit(code ?? 0)); };
import { applyConfig } from "../src/config.mjs"; applyConfig();   // config env fills what the shell did not set
import fs0 from "node:fs";
const TMP = path.join(process.env.SCRIM_HOME || path.join(process.env.HOME, ".scrim"), "tmp"); fs0.mkdirSync(TMP, { recursive: true, mode: 0o700 }); process.env.TMPDIR = TMP;   // frames hold screen content: private scratch, not shared /tmp
const H = process.env.HOME, home = process.env.SCRIM_HOME || path.join(H, ".scrim");
switch (cmd) {
  case "gate": run("gate.mjs", [...rest, ...(rest.includes("--vault") ? [] : ["--vault", path.join(home, "vault.json")]), ...(rest.includes("--outbox") ? [] : ["--outbox", path.join(home, "outbox")])]); break;
  case "audit": run("audit.mjs", rest.length ? rest : [path.join(home, "outbox")]); break;
  case "name": run("name.mjs", ["--vault", path.join(home, "vault.json"), ...rest]); break;
  case "restore": run("restore.mjs", ["--vault", path.join(home, "vault.json"), ...rest]); break;
  case "serve": serve("serve.mjs", rest); break;
  case "pharos": run("pharos-cli.mjs", rest); break;
  case "names": run("names-cli.mjs", rest); break;
  case "known": run("known.mjs", rest); break;
  case "proxy": serve("proxy.mjs", rest); break;
  case "safe": run("safe-cli.mjs", rest); break;
  case "allow": run("allow.mjs", rest); break;
  case "hook": { // FAIL CLOSED: Claude Code lets a prompt through when a hook crashes, so any error here becomes an explicit block.
    const r = spawnSync("node", [path.join(S, "hook.mjs"), ...rest], { input: fs.readFileSync(0), encoding: "utf8" });
    if (r.status === 0) { process.stdout.write(r.stdout); process.exit(0); }
    const L = (r.stderr || "").split("\n").map((x) => x.trim()).filter(Boolean), why = (L.find((x) => /^(scrim:|[A-Za-z]*Error(\s\[|:))/.test(x)) || L.find((x) => !/^(at |Node\.js|\^|\{)/.test(x)) || "hook failed").slice(0, 160);
    console.log(JSON.stringify({ decision: "block", reason: `scrim could not check this message, so it is blocked (${why}). Fix scrim or run: scrim doctor` })); process.exit(0); }
  case "front": run("front.mjs", rest); break;
  case "doctor": run("doctor.mjs", rest); break;
  default: console.log(`scrim — stable-proxy PII/face gate in front of a frontier agent. Everything runs locally.
  scrim gate <frame.png> "<prompt>"   lint frame+prompt, write exactly what may be sent to ~/.scrim/outbox
  scrim audit                         verify the hash chain, write outbox/audit.html (what the frontier saw)
  scrim name FACE_1 "Pat"             give a referent your own pseudonym
  scrim restore < reply.txt           swap proxies back to real values, locally
  scrim serve [--port 18800]          live browser page: what the frontier saw, the conservativeness dial, the measured trade-off
  scrim pharos init --lib <pharos lib>|status|tail   scrim\'s door onto the shared log (never writes a real value)
  scrim names build --given F --surnames F   mechanical name lists (public frequency data you supply)
  scrim known [add <term>]            the owner\'s own identifiers (username, hostname, real name are learned automatically)
  scrim proxy [--port 18810]          SEAL gateway for Claude Code: aliases out, real values back, model told (ANTHROPIC_BASE_URL)
  scrim safe init [n]|status|revoke    one-time safe words: say it alone, the model asks, say it again with your message
  scrim allow add|list|seed [--write]  terms that look like names but are not people (your projects/agents)
  scrim hook                          Claude Code UserPromptSubmit hook: block prompts that carry PII
  scrim front [--enable]              put scrim in front of coding agents (prints the change; --enable applies it)
  scrim doctor                        what is wired, what is a typed gap`);
}
