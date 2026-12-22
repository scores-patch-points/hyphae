#!/usr/bin/env node
// scrim serve [--port 18800] [--no-open] — live local page: everything the frontier was handed, hash-chain status, the conservativeness dial, and the measured trade-off.
// Loopback only. Serves only outbox entries it can name; the vault is never read here. Real values are not on this page because they are not in the outbox.
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import crypto from "node:crypto"; import { spawn } from "node:child_process";
const a = process.argv.slice(2), PORT = +(a[a.indexOf("--port") + 1] || 18800), HOME = process.env.SCRIM_HOME || path.join(process.env.HOME, ".scrim"), OUT = path.join(HOME, "outbox");
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex"), rd = (f) => { try { return fs.readFileSync(f); } catch { return null; } };
function state() {
  const log = (rd(path.join(OUT, "prompt-log.jsonl"))?.toString().trim().split("\n").filter(Boolean) || []).map((x) => JSON.parse(x)); let prev = "0".repeat(64);
  const entries = log.map((e) => { const { hash, ...b } = e, d = path.join(OUT, e.n), to = e.mode !== "frame" && !!e.mode;
    const chain = e.prev === prev && sha(JSON.stringify(b)) === hash; prev = hash;
    const fb = to ? rd(path.join(d, "reading.txt")) : rd(path.join(d, "frame.png")), pb = rd(path.join(d, "prompt.txt"));
    const files = !!pb && sha(pb.toString()) === e.sent_prompt_sha && (to ? !!fb && sha(fb.toString()) === e.sent_reading_sha && !fs.existsSync(path.join(d, "frame.png")) : !!fb && sha(fb) === e.sent_frame_sha);
    return { n: e.n, at: e.at, level: e.level ?? 0, mode: e.mode || "frame", intact: chain && files, frame_redactions: e.frame_redactions, faces: e.frame_faces, image_regions: e.frame_image_regions, frame_proxies: e.frame_proxies, prompt_proxies: e.prompt_proxies, prompt: pb?.toString() ?? null, reading: to ? fb?.toString() ?? null : null }; });
  const j = (f) => { try { return JSON.parse(rd(path.join(HOME, f))); } catch { return null; } };
  let level = 0; try { level = JSON.parse(rd(path.join(HOME, "config.json"))).level ?? 0; } catch {}
  return { level, entries: entries.reverse(), tradeoff: j("tradeoff.json"), heldout: j("tradeoff-heldout.json") };
}
const ok = (req) => /^(127\.0\.0\.1|localhost):\d+$/.test(req.headers.host || "");
http.createServer((req, res) => {
  if (!ok(req)) { res.writeHead(403).end(); return; }
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/") { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(PAGE); return; }
  if (u.pathname === "/api/state") { res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(state())); return; }
  const m = u.pathname.match(/^\/file\/(\d{4})\/frame\.png$/); if (m) { const b = rd(path.join(OUT, m[1], "frame.png")); b ? res.writeHead(200, { "content-type": "image/png" }).end(b) : res.writeHead(404).end(); return; }
  if (u.pathname === "/api/level" && req.method === "POST") { if (req.headers["x-scrim"] !== "1" || (req.headers.origin && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(req.headers.origin))) { res.writeHead(403).end(); return; }
    let body = ""; req.on("data", (c) => (body += c)); req.on("end", () => { const L = +JSON.parse(body || "{}").level; if (![0, 1, 2, 3].includes(L)) { res.writeHead(400).end(); return; } fs.mkdirSync(HOME, { recursive: true }); // merge: keep the env block
    const cf = path.join(HOME, "config.json"); let cur = {}; try { cur = JSON.parse(fs.readFileSync(cf, "utf8")); } catch {} fs.writeFileSync(cf, JSON.stringify({ ...cur, level: L }, null, 1)); res.writeHead(200).end("{}"); }); return; }
  res.writeHead(404).end();
}).listen(PORT, "127.0.0.1", () => { const url = `http://127.0.0.1:${PORT}`; console.log("scrim serving " + url + "  (Ctrl-C to stop)"); if (!a.includes("--no-open")) spawn("open", [url], { stdio: "ignore" }).unref(); });
const DESC = ["0 · detectors only", "1 · + any 4+ digit number", "2 · + any token with a digit, + capitalised words mid-sentence", "3 · + every capitalised word; frames with text go out as reading only"];
const PAGE = `<!doctype html><meta charset=utf-8><title>scrim — what the frontier saw</title>
<style>body{font:14px system-ui;max-width:1100px;margin:1.5em auto;padding:0 1em;color:#111}h1{font-size:20px}.bar{display:flex;gap:1em;flex-wrap:wrap;align-items:center;padding:10px;border:1px solid #ccc;border-radius:8px}
.e{border:1px solid #ccc;border-radius:8px;margin:12px 0;padding:10px}.bad{border-color:#c00;background:#fff0f0}.row{display:flex;gap:14px;align-items:flex-start}img{max-width:55%;border:1px solid #888}pre{white-space:pre-wrap;margin:0;flex:1}
.b{font:11px monospace;padding:1px 6px;border-radius:9px;background:#eee;margin-right:4px}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:3px 8px;text-align:right}label{display:block;margin:2px 0}small{color:#555}</style>
<h1>What the frontier saw <small id=chain></small></h1>
<p><small>Exactly what was handed over, nothing else. The originals never leave this Mac and are not stored here (only a hash); the real values live in the local vault, which this page never reads.</small></p>
<div class=bar><div id=lv></div><div id=tr></div></div><div id=list></div>
<script>const DESC=${JSON.stringify(DESC)};let cur=-1;
const esc=s=>String(s).replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]));
async function setLevel(L){await fetch("/api/level",{method:"POST",headers:{"x-scrim":"1"},body:JSON.stringify({level:L})});load()}
function tr(t,name){if(!t)return"";return "<b>"+name+"</b> <small>("+t.n_prompts+" prompts; utility = task words still readable, a proxy not model quality)</small><table><tr><th>level<th>secrets leaked<th>utility</tr>"+t.rows.map(r=>"<tr><td>"+r.level+"<td>"+r.leaked+"/"+r.secrets+"<td>"+r.utility+"</tr>").join("")+"</table>"}
async function load(){const s=await (await fetch("/api/state")).json();
 document.getElementById("chain").textContent=s.entries.every(e=>e.intact)?"· chain verified ("+s.entries.length+")":"· CHAIN BROKEN";
 document.getElementById("lv").innerHTML="<b>Conservativeness</b> (applies to the next send)"+DESC.map((d,i)=>"<label><input type=radio name=lv "+(i===s.level?"checked":"")+" onchange=setLevel("+i+")> "+esc(d)+"</label>").join("");
 document.getElementById("tr").innerHTML=tr(s.heldout,"held-out")+"<br>"+tr(s.tradeoff,"dev");
 const h=s.entries.map(e=>"<div class='e "+(e.intact?"":"bad")+"'><div><b>#"+e.n+"</b> "+esc(e.at)+" <span class=b>level "+e.level+"</span><span class=b>"+e.mode+"</span><span class=b>"+(e.intact?"intact":"TAMPERED")+"</span>"+(e.image_regions?"<span class=b>"+e.image_regions+" image region(s) withheld</span>":"")+(e.faces&&e.faces.length?"<span class=b>"+e.faces.join(",")+"</span>":"")+"<br><small>frame proxies: "+esc(JSON.stringify(e.frame_proxies||[]))+" · prompt proxies: "+esc(JSON.stringify(e.prompt_proxies||{}))+"</small></div><div class=row>"+(e.mode!=="frame"?"<pre>TEXT-ONLY (no pixels sent)\\n"+esc(e.reading||"")+"</pre>":"<img src=/file/"+e.n+"/frame.png>")+"<pre>"+esc(e.prompt||"")+"</pre></div></div>").join("");
 const k=JSON.stringify([s.level,s.entries.length,s.entries.map(e=>e.intact)]);if(k!==cur){cur=k;document.getElementById("list").innerHTML=h||"<p>Nothing sent yet.</p>"}}
load();setInterval(load,3000)</script>`;
// die with the launcher: if the parent is gone (ppid 1) nothing owns this server any more
setInterval(() => { if (process.ppid === 1) process.exit(0); }, 2000).unref();
