#!/usr/bin/env node
// scrim proxy [--port 18810] [--upstream https://api.anthropic.com] — a local gateway for the Anthropic Messages API (Claude Code: ANTHROPIC_BASE_URL=http://127.0.0.1:18810).
// SEAL, don't reject: requests are sealed with stable aliases, the model is told, responses are restored mechanically. Loopback only. Logs counts, never values.
import crypto from "node:crypto"; import http from "node:http"; import fs from "node:fs"; import path from "node:path";
import { applyConfig, home } from "./config.mjs"; applyConfig();
import { Vault } from "./vault.mjs"; import { makeSealer, makeUnsealStream, unsealResponse, unsealAny } from "./seal.mjs"; import { levelNow } from "./level.mjs";
const a = process.argv.slice(2), val = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
const PORT = Number(val("--port", 18810)), UP = (val("--upstream", process.env.SCRIM_UPSTREAM || "https://api.anthropic.com")).replace(/\/$/, ""), LISTEN = val("--host", "127.0.0.1");
if (!["127.0.0.1", "localhost", "::1"].includes(LISTEN)) { console.error("scrim: the gateway listens on loopback only"); process.exit(64); }
fs.mkdirSync(home(), { recursive: true, mode: 0o700 }); const vault = new Vault(path.join(home(), "vault.json")), stats = {}, sealer = makeSealer(vault, { level: levelNow(), stats });
// pharos: seal records are written by a WORKER (a weave costs ~100 ms on a 10k-entry log and must not stall the stream). Best effort: the request is sealed either way; a miss is counted.
// The privacy guard runs HERE, before anything is posted: an entry holding a real value never leaves this thread.
import { Worker } from "node:worker_threads";
let pharos = { on: false, why: "starting", starting: true }; const pharosMiss = { n: 0 }, pending = [];
const pw = new Worker(new URL("./pharos-worker.mjs", import.meta.url), { env: process.env });
pw.on("message", (m) => { if (m.ready) { pharos = m; if (!m.on) { console.error("scrim: pharos door off (" + m.why + "): seal records go to proxy.log only"); pharosMiss.n += pending.length; } else for (const q of pending) pw.postMessage(q); pending.length = 0; } else if (m.refused) { pharosMiss.n++; log({ pharos_refused: String(m.refused).slice(0, 100), kind: m.kind }); } });
pw.on("error", (e) => { pharos = { on: false, why: String(e.message).slice(0, 100) }; }); pw.unref();
const pweave = (input) => { if (!pharos.on && !pharos.starting) { pharosMiss.n++; return; } const j = JSON.stringify(input); for (const v of Object.values(vault.d.real || {})) if (v && v.length >= 4 && j.includes(v)) { pharosMiss.n++; return; } if (pharos.starting) pending.push(input); else pw.postMessage(input); };
vault.onNew = (alias, cls) => { if (["name", "handle", "host"].includes(cls)) pweave({ cell: "INS·Figure", kind: "scrim.being", addr: `alias:${alias}`, body: { alias, class: cls, note: "the value is held by the local vault, never written here" } }); };
const log = (r) => { try { fs.appendFileSync(path.join(home(), "proxy.log"), JSON.stringify({ at: new Date().toISOString(), ...r }) + "\n"); } catch {} };
const SKIP_REQ = new Set(["host", "content-length", "connection", "accept-encoding", "transfer-encoding"]), SKIP_RES = new Set(["content-length", "content-encoding", "transfer-encoding", "connection"]);
http.createServer(async (req, res) => {
  if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(req.headers.host || "")) { res.writeHead(403).end("scrim: loopback only"); return; }
  const chunks = []; for await (const c of req) chunks.push(c); let body = Buffer.concat(chunks), sealedN = 0, isMsg = false;
  const decBefore = JSON.parse(JSON.stringify(stats.dec || { sealed: 0, kept: 0, by_state: {}, by_sources: {}, refused_by: {} })), classesBefore = { ...(stats.classes || {}) }, classesNow = () => Object.fromEntries(Object.entries(stats.classes || {}).map(([k, n]) => [k, n - (classesBefore[k] || 0)]).filter(([, n]) => n > 0));
  const before = stats.sealed || 0, degradedBefore = stats.degraded || 0;
  try { if (req.method === "POST" && /^\/v1\//.test(req.url) && (req.headers["content-type"] || "").includes("json")) { const j = JSON.parse(body.toString("utf8")); isMsg = true; body = Buffer.from(JSON.stringify(Array.isArray(j.messages) ? await sealer(j) : await sealer.generic(j))); sealedN = (stats.sealed || 0) - before; } }
  catch (e) { log({ error: "seal failed", msg: String(e.message).slice(0, 120) }); res.writeHead(502, { "content-type": "application/json" }).end(JSON.stringify({ type: "error", error: { type: "scrim_error", message: "scrim could not seal this request, so nothing was sent" } })); return; }   // never forward unsealed
  if (isMsg && process.env.SCRIM_DUMP_DIR) { try { fs.mkdirSync(process.env.SCRIM_DUMP_DIR, { recursive: true }); fs.writeFileSync(path.join(process.env.SCRIM_DUMP_DIR, `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.json`), body); } catch {} }   // debug: the SEALED body exactly as forwarded; headers are never dumped
  const headers = {}; for (const [k, v] of Object.entries(req.headers)) if (!SKIP_REQ.has(k)) headers[k] = v; headers["accept-encoding"] = "identity";
  let up; try { up = await fetch(UP + req.url, { method: req.method, headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : body, duplex: "half" }); }
  catch (e) { res.writeHead(502).end("scrim: upstream unreachable: " + e.message); return; }
  const rh = {}; up.headers.forEach((v, k) => { if (!SKIP_RES.has(k)) rh[k] = v; });
  if (isMsg && (up.headers.get("content-type") || "").includes("text/event-stream")) {
    res.writeHead(up.status, rh); const un = makeUnsealStream(vault), dec = new TextDecoder();
    for await (const chunk of up.body) { const o = un.feed(dec.decode(chunk, { stream: true })); if (o) res.write(o); } const t = un.end(); if (t) res.write(t); res.end();
  } else if (isMsg && (up.headers.get("content-type") || "").includes("json")) {
    const j = await up.json(); res.writeHead(up.status, rh).end(JSON.stringify(Array.isArray(j.content) ? unsealResponse(vault, j) : unsealAny(vault, j)));
  } else { res.writeHead(up.status, rh); res.end(Buffer.from(await up.arrayBuffer())); }
  if (isMsg) { const deg = (stats.degraded || 0) - degradedBefore > 0; log({ path: req.url.split("?")[0], sealed: sealedN, degraded: deg, status: up.status });
    { const D = stats.dec || { sealed: 0, kept: 0, by_state: {}, by_sources: {}, refused_by: {} }, sub = (a, b) => Object.fromEntries(Object.entries(a).map(([k, n]) => [k, n - (b[k] || 0)]).filter(([, n]) => n > 0));
      const dd = { judge: stats.judge, sealed: D.sealed - decBefore.sealed, kept: D.kept - decBefore.kept, by_state: sub(D.by_state, decBefore.by_state), by_sources: sub(D.by_sources, decBefore.by_sources), refused_by: sub(D.refused_by, decBefore.refused_by) };
      if (dd.sealed + dd.kept > 0) pweave({ cell: "REC·Figure", kind: "scrim.decision", addr: `decision:${crypto.createHash("sha256").update(body).digest("hex").slice(0, 16)}`, body: { ...dd, path: req.url.split("?")[0], for: "owner", note: "Penelope's contract: a verdict must survive removing any one source; values are never written here" } }); }
    pweave({ cell: "SIG·Figure", kind: "scrim.seal", addr: `req:${crypto.createHash("sha256").update(body).digest("hex").slice(0, 16)}`, body: { path: req.url.split("?")[0], sealed: sealedN, classes: classesNow(), level: levelNow(), degraded: deg, status: up.status, note: "values are sealed as aliases; none is written here" } }); }
}).listen(PORT, LISTEN, () => console.log(`scrim gateway on http://${LISTEN}:${PORT} -> ${UP}   (Claude Code: ANTHROPIC_BASE_URL=http://${LISTEN}:${PORT} claude)`));
// die with the launcher: if the parent is gone (ppid 1) nothing owns this server any more
setInterval(() => { if (process.ppid === 1) process.exit(0); }, 2000).unref();
