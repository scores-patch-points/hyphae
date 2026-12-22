// seal.mjs — SEAL, don't reject. Outgoing: every piece of text becomes stable aliases (§NAME_3§). Incoming: aliases are mechanically replaced with the real values.
// The model is told aliasing is active (NOTE). Over-aliasing is preferred to missing a value: if the local model is down the regex layers still seal. Nothing is ever sent unsealed.
import crypto from "node:crypto";
import { sanitizePrompt } from "./sanitize.mjs";
export const wrap = (id) => `§${id}§`;
const ALIAS = /§([A-Z]+_\d+)§/g, ALIAS_LIKE = /§[A-Z]+_\d+§/, ALIAS_LIKE_SPLIT = /(§[A-Z]+_\d+§)/;
export const NOTE = "PRIVACY ALIASING IS ACTIVE (scrim). Personal and sensitive values in this conversation have been replaced by stable aliases written like §NAME_0§ or §EMAIL_0§ (these two are only examples). The same value always has the same alias. Treat an alias as the real value: use it verbatim, including the § marks, in your replies, file edits, shell commands and tool calls. It is replaced with the real value automatically on the way back to the user's machine. Do not try to guess, reconstruct or describe what an alias hides, do not alter or split an alias, and do not ask the user to reveal one. Images and files that could not be sealed are withheld and shown as a bracketed note. If you need a fact that an alias hides, ask a question that does not need the real value.";
// Tools that reach the open internet get NO restoration: a prompt-injected model could otherwise smuggle real values out by writing an alias into a URL. (Typed gap: Bash with curl/wget is not covered.)
export const NO_RESTORE = /^(?:WebFetch|WebSearch|web_search|web_fetch|code_execution|bash_code_execution|text_editor_code_execution)$/;
const SERVER_KINDS = new Set(["server_tool_use", "mcp_tool_use"]);   // these run on the provider side, out of the user's hands
// A shell command that reaches the network is not restored either (a prompt-injected model could write an alias into a curl). Hand-set list (typed gap).
const NETCMD = /(?:^|[\s;&|`(])(?:curl|wget|nc|ncat|netcat|socat|ssh|scp|sftp|rsync|ftp|telnet|dig|nslookup|ping|openssl\s+s_client|git\s+(?:push|clone|fetch|remote)|gh|npm\s+publish|pip\s+install|docker\s+(?:push|pull)|aws|gcloud|az|kubectl)\b/;
export const noRestoreFor = (kind, name, inputObj) => SERVER_KINDS.has(kind) || NO_RESTORE.test(name || "") || (typeof inputObj?.command === "string" && NETCMD.test(inputObj.command));
export const unsealText = (vault, t) => t.replace(ALIAS, (m, id) => vault.d.real[id] ?? m);
const unsealDeep = (vault, v) => typeof v === "string" ? unsealText(vault, v) : Array.isArray(v) ? v.map((x) => unsealDeep(vault, x)) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unsealDeep(vault, x)])) : v;
export const unsealJSONString = (vault, s) => { try { return JSON.stringify(unsealDeep(vault, JSON.parse(s))); } catch { return s.replace(ALIAS, (m, id) => { const r = vault.d.real[id]; return r == null ? m : JSON.stringify(r).slice(1, -1); }); } };

export function makeSealer(vault, { level = 1, nerMax = 4000, stats = {}, budgetMs = null } = {}) {
  const cache = new Map(), sha = (t) => crypto.createHash("sha256").update(t).digest("hex"), budget = { until: 0 };
  const remember = (k, v) => { cache.set(k, v); if (cache.size > 6000) cache.delete(cache.keys().next().value); };   // bounded: oldest out
  async function sealString(t, { allowNer }) {
    if (!t || t.length < 2) return t; if (allowNer && Date.now() > budget.until) { allowNer = false; stats.budgetSkips = (stats.budgetSkips || 0) + 1; }   // the local model has a time budget per request; past it the regex layers still seal
    const k = sha(t) + allowNer; if (cache.has(k)) return cache.get(k);
    // text that already LOOKS like an alias is sealed as itself, so echoing it can never restore a real value the model was not shown
    if (ALIAS_LIKE.test(t)) { ALIAS_LIKE.lastIndex = 0; const parts = t.split(ALIAS_LIKE_SPLIT); const out = []; for (let i = 0; i < parts.length; i++) out.push(i % 2 ? wrap(vault.proxy("literal", parts[i])) : (parts[i] ? await sealString(parts[i], { allowNer }) : "")); const r0 = out.join(""); remember(k, r0); return r0; }
    let r; try { r = await sanitizePrompt(t, vault, level, { ner: allowNer && t.length <= nerMax, wrap }); } catch (e) { stats.degraded = (stats.degraded || 0) + 1; r = await sanitizePrompt(t, vault, level, { ner: false, wrap }); }   // model down: regex layers still seal
    stats.sealed = (stats.sealed || 0) + r.spans.length; for (const sp of r.spans) { stats.classes ||= {}; stats.classes[sp.cls] = (stats.classes[sp.cls] || 0) + 1; } if (r.decision) { const D = (stats.dec ||= { sealed: 0, kept: 0, by_state: {}, by_sources: {}, refused_by: {} }); D.sealed += r.decision.sealed; D.kept += r.decision.kept; for (const k of ["by_state", "by_sources", "refused_by"]) for (const [x, n] of Object.entries(r.decision[k])) D[k][x] = (D[k][x] || 0) + n; stats.judge = r.decision.judge; } remember(k, r.sent); return r.sent;
  }
  const withheld = (kind, n) => ({ type: "text", text: `[${kind} withheld by scrim: ${n} bytes]` });
  // A value split across two ADJACENT text blocks would be invisible to each block alone. Detect on the joined text; if a hit crosses a boundary, merge those blocks (cache_control blocks are never merged).
  async function mergeCrossing(blocks) {
    if (!Array.isArray(blocks)) return blocks; const out = [];
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i]; const plain = (x) => x && x.type === "text" && typeof x.text === "string" && !x.cache_control;
      if (!plain(b)) { out.push(b); continue; }
      let j = i; while (j + 1 < blocks.length && plain(blocks[j + 1])) j++;
      if (j === i) { out.push(b); continue; }
      const group = blocks.slice(i, j + 1), bounds = []; let at = 0; for (const g of group.slice(0, -1)) { at += g.text.length; bounds.push(at); }
      let r; try { r = await sanitizePrompt(group.map((g) => g.text).join(""), vault, level, { ner: false }); } catch { r = { spans: [] }; }
      if (!r.spans.some((sp) => bounds.some((bd) => sp.start < bd && sp.end > bd))) out.push(...group); else out.push({ ...group[0], text: group.map((g) => g.text).join("") });
      i = j;
    }
    return out;
  }
  async function sealBlock(b, role) {
    if (typeof b === "string") return sealString(b, { allowNer: true });
    if (!b || typeof b !== "object") return b;
    switch (b.type) {
      case "text": return { ...b, text: await sealString(b.text, { allowNer: true }) };
      case "image": return withheld("image", JSON.stringify(b.source || {}).length);
      case "document": return withheld("document", JSON.stringify(b.source || {}).length);
      case "tool_result": return { ...b, content: Array.isArray(b.content) ? await Promise.all((await mergeCrossing(b.content)).map((x) => sealBlock(x, "tool"))) : typeof b.content === "string" ? await sealString(b.content, { allowNer: true }) : b.content };
      case "tool_use": return { ...b, input: await sealDeep(b.input) };
      case "thinking": case "redacted_thinking": return b;                 // signed by the API: untouched
      default: return b;
    }
  }
  async function sealDeep(v) { return typeof v === "string" ? sealString(v, { allowNer: false }) : Array.isArray(v) ? Promise.all(v.map(sealDeep)) : v && typeof v === "object" ? Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [await sealString(k, { allowNer: false }), await sealDeep(x)]))) : v; }
  /** body: an Anthropic /v1/messages request. Returns the sealed request, with the note appended to the system prompt. */
  // Any other JSON body (batches, legacy completions, new endpoints): every string is sealed except structural keys. Nothing is restored into structure.
  const KEEP = new Set(["model", "type", "role", "id", "custom_id", "tool_use_id", "signature", "media_type", "anthropic_version", "name"]);
  async function generic(v, key) { return typeof v === "string" ? (KEEP.has(key) ? v : sealString(v, { allowNer: false })) : Array.isArray(v) ? Promise.all(v.map((x) => generic(x, key))) : v && typeof v === "object" ? Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await generic(x, k)]))) : v; }
  const sealer = async function sealRequest(body) {
    budget.until = Date.now() + (budgetMs ?? 8000); const out = { ...body };
    if (Array.isArray(body.messages)) out.messages = await Promise.all(body.messages.map(async (m) => ({ ...m, content: Array.isArray(m.content) ? await Promise.all((await mergeCrossing(m.content)).map((b) => sealBlock(b, m.role))) : await sealBlock(m.content, m.role) })));
    const sys = typeof body.system === "string" ? await sealString(body.system, { allowNer: false }) : Array.isArray(body.system) ? await Promise.all((await mergeCrossing(body.system)).map((b) => b && b.type === "text" ? sealBlock(b, "system") : b)) : null;
    out.system = typeof sys === "string" ? sys + "\n\n" + NOTE : Array.isArray(sys) ? [...sys, { type: "text", text: NOTE }] : NOTE;   // appended last: the cached prefix is untouched
    return out;
  };
  sealer.generic = generic; return sealer;
}

/** Streaming unsealer for Anthropic SSE. feed(chunk) -> string to forward; end() -> trailing string. */
export function makeUnsealStream(vault) {
  let buf = ""; const blocks = {};
  const sse = (type, data) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  function emitText(idx, flush) {
    const b = blocks[idx]; let t = b.hold; b.hold = "";
    if (!flush && ((t.match(/§/g) || []).length % 2) === 1) { const i = t.lastIndexOf("§"); if (t.length - i < 40) { b.hold = t.slice(i); t = t.slice(0, i); } }   // an odd number of § means the last one OPENS an alias that has not closed yet: hold it back
    return unsealText(vault, t);
  }
  function handle(raw) {
    const lines = raw.split("\n"), ev = (lines.find((l) => l.startsWith("event:")) || "").slice(6).trim(), dl = lines.find((l) => l.startsWith("data:")); if (!dl) return raw + "\n\n";
    let d; try { d = JSON.parse(dl.slice(5)); } catch { return raw + "\n\n"; } const idx = d.index;
    if (d.type === "content_block_start") { blocks[idx] = { kind: d.content_block?.type, name: d.content_block?.name || "", hold: "", json: "" }; return raw + "\n\n"; }
    if (d.type === "content_block_delta" && blocks[idx]) {
      const b = blocks[idx];
      if (d.delta?.type === "text_delta") { b.hold += d.delta.text; const t = emitText(idx, false); return t ? sse("content_block_delta", { ...d, delta: { type: "text_delta", text: t } }) : ""; }
      if (d.delta?.type === "input_json_delta") { b.json += d.delta.partial_json; return ""; }   // a tool call is restored whole at its end
      return raw + "\n\n";
    }
    if (d.type === "content_block_stop" && blocks[idx]) {
      const b = blocks[idx]; let out = "";
      if (b.kind === "text" && b.hold) { const t = emitText(idx, true); if (t) out += sse("content_block_delta", { type: "content_block_delta", index: idx, delta: { type: "text_delta", text: t } }); }
      if (b.json) out += sse("content_block_delta", { type: "content_block_delta", index: idx, delta: { type: "input_json_delta", partial_json: (() => { let o = null; try { o = JSON.parse(b.json); } catch {} return noRestoreFor(b.kind, b.name, o) ? b.json : unsealJSONString(vault, b.json); })() } });
      delete blocks[idx]; return out + raw + "\n\n";
    }
    return raw + "\n\n";
  }
  return { feed(chunk) { buf = (buf + chunk).replace(/\r\n/g, "\n"); let out = ""; for (let i = buf.indexOf("\n\n"); i >= 0; i = buf.indexOf("\n\n")) { out += handle(buf.slice(0, i)); buf = buf.slice(i + 2); } return out; }, end() { const r = buf; buf = ""; return r; } };
}
/** Non-streaming response: restore text and tool_use input. */
export const unsealAny = (vault, v) => unsealDeep(vault, v);
export const unsealResponse = (vault, r) => ({ ...r, content: (r.content || []).map((b) => b.type === "text" ? { ...b, text: unsealText(vault, b.text) } : (b.type === "tool_use" || b.type === "server_tool_use" || b.type === "mcp_tool_use") ? { ...b, input: noRestoreFor(b.type, b.name, b.input) ? b.input : unsealDeep(vault, b.input) } : b) });
