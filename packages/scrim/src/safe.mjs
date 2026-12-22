// safe.mjs — the safe-word override: a mechanical three-beat handshake, one-time words.
//   1  the user sends a safe word BY ITSELF           -> the hook starts a challenge (nonce) and tells the model to ask for confirmation
//   2  the model asks (its message must contain the nonce: the hook READS THE TRANSCRIPT to check)
//   3  the user sends the same word again WITH the message to pass unfiltered -> allowed once; the word is burned
// A word that is exposed and not confirmed within TTL is burned. Words are stored only as HMACs (0600). Overrides are logged without content.
import fs from "node:fs"; import path from "node:path"; import crypto from "node:crypto";
import { home } from "./config.mjs";
export const TTL_MS = 5 * 60 * 1000;
const file = () => path.join(home(), "safe.json"), now = () => Number(process.env.SCRIM_NOW || Date.now());
const load = () => { try { return JSON.parse(fs.readFileSync(file(), "utf8")); } catch { return null; } };
const save = (d) => { fs.mkdirSync(home(), { recursive: true, mode: 0o700 }); fs.writeFileSync(file(), JSON.stringify(d), { mode: 0o600 }); fs.chmodSync(file(), 0o600); };
const mac = (d, w) => crypto.createHmac("sha256", d.key).update(w.toLowerCase()).digest("hex");
const eq = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
export function words(n) {   // n one-time words: three dictionary words and two digits, typeable on a phone
  const D = fs.readFileSync("/usr/share/dict/words", "utf8").split("\n").filter((w) => /^[a-z]{4,6}$/.test(w)), out = [];
  for (let i = 0; i < n; i++) out.push([0, 1, 2].map(() => D[crypto.randomInt(D.length)]).join("-") + "-" + String(crypto.randomInt(100)).padStart(2, "0")); return out;
}
export function init(count = 12) { const d = { key: crypto.randomBytes(32).toString("hex"), entries: [] }, ws = words(count); for (const w of ws) d.entries.push({ h: mac(d, w), state: "unused" }); save(d); return ws; }
export const status = () => { const d = load(); if (!d) return null; const c = {}; for (const e of d.entries) c[e.state] = (c[e.state] || 0) + 1; return c; };
export const revoke = () => { try { fs.unlinkSync(file()); return true; } catch { return false; } };
const tokens = (p) => p.split(/[\s,;:()"'`<>[\]{}]+/).filter(Boolean);
const lastAssistantText = (tp) => { try { const L = fs.readFileSync(tp, "utf8").trim().split("\n").slice(-200); for (let i = L.length - 1; i >= 0; i--) { let o; try { o = JSON.parse(L[i]); } catch { continue; } if (o.type === "assistant" || o.message?.role === "assistant") { const c = o.message?.content; const t = typeof c === "string" ? c : (c || []).filter((b) => b.type === "text").map((b) => b.text).join("\n"); if (t) return t; } } } catch {} return ""; };
const log = (rec) => { try { fs.appendFileSync(path.join(home(), "safe.log"), JSON.stringify({ at: new Date(now()).toISOString(), ...rec }) + "\n"); } catch {} };
/** handle(input) -> null (no safe word present: carry on) | {allow:true} | {block:"reason"} | {context:"text"} */
export function handle(input) {
  const d = load(); if (!d) return null; const prompt = input.prompt || "", toks = tokens(prompt);
  // expire exposed-but-unconfirmed words: burned
  let dirty = false; for (const e of d.entries) if (e.state === "pending" && now() - e.at > TTL_MS) { e.state = "burned"; dirty = true; log({ event: "expired" }); }
  let hit = null; for (const e of d.entries) for (const t of toks) if (e.state !== "burned" && eq(mac(d, t), e.h)) hit = { e, t };
  if (dirty) save(d); if (!hit) return null;
  const only = toks.length === 1, e = hit.e;
  if (e.state === "unused") {
    if (!only) { return { block: "scrim: to override, first send the safe word BY ITSELF (nothing else in the message). It will start a confirmation; your message was not sent." }; }
    e.state = "pending"; e.at = now(); e.nonce = crypto.randomBytes(3).toString("hex"); e.session = input.session_id || null; save(d); log({ event: "challenge", session: e.session });
    return { context: `SCRIM OVERRIDE HANDSHAKE, step 1 of 3. The user sent a safe word. Reply with ONLY this sentence, nothing else, and call no tools: "Override requested (ref ${e.nonce}). To confirm, send your safe word again together with the message you want sent unfiltered. This expires in 5 minutes."` };
  }
  // pending
  if (e.session && input.session_id && e.session !== input.session_id) return { block: "scrim: this override was started in a different session. Start again there." };
  if (only) return { block: "scrim: send the safe word again TOGETHER with the message you want sent unfiltered." };
  const said = lastAssistantText(input.transcript_path || "");
  if (!said.includes(e.nonce)) return { block: `scrim: the assistant has not asked for confirmation yet (its last message must carry ref ${e.nonce}). Wait for it, then send the word again with your message.` };
  e.state = "burned"; save(d); log({ event: "override", session: e.session, kinds: "see hook.log" });
  return { allow: true, overridden: true };
}
