// decode.mjs — personal data in disguise. Anything that decodes (up to 4 layers: base64/base64url/base32, hex, binary, percent, \x \u escapes, then zlib/gzip of the bytes) is rescanned
// with the same detectors; a token whose decoding holds personal data becomes an `encoded` proxy. A token that CANNOT be read (random-looking bytes: encrypted, compressed, binary)
// becomes `opaque`: what is unknowable is not sent. Whole-text transforms (rot13, reversed) cannot be mapped back to a span, so they refuse the send (see refuseReason).
// regex-ok: these match the FORMAT of encodings, not meaning. TYPED GAPS (hand-set, rule 13): MIN_TOKEN, OPAQUE_MIN, OPAQUE_ENTROPY, hash-like lengths 32/40/64 (allowed below level 2).
import zlib from "node:zlib";
export const SET = { MIN_TOKEN: 8, OPAQUE_MIN: 24, OPAQUE_ENTROPY: 4.0, MAX_DEPTH: 4, MAX_BYTES: 1 << 20, HASH_LENGTHS: [32, 40, 64] };
const printable = (b) => { if (!b.length) return false; for (const c of b) if ((c < 32 && c !== 9 && c !== 10 && c !== 13) || c === 127) return false; let hi = 0; for (const c of b) if (c >= 128) hi++; return hi / b.length <= 0.3; };   // real decoded text has no control bytes; one corrupted character (an OCR slip) makes it unreadable, and unreadable is withheld
const entropy = (s) => { const f = {}; for (const c of s) f[c] = (f[c] || 0) + 1; return -Object.values(f).reduce((a, n) => a + (n / s.length) * Math.log2(n / s.length), 0); };
function b32(s) { const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let bits = "", out = []; for (const c of s.replace(/=+$/, "").toUpperCase()) { const i = A.indexOf(c); if (i < 0) return null; bits += i.toString(2).padStart(5, "0"); } for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out); }
function candidates(tok) {   // every plausible decoding of a token, as Buffers
  const out = [], t = tok.trim();
  if (/^[A-Za-z0-9+/_-]{8,}={0,2}$/.test(t) && t.length % 4 !== 1) { try { out.push(Buffer.from(t.replace(/-/g, "+").replace(/_/g, "/"), "base64")); } catch {} }
  if (/^[A-Z2-7]{8,}=*$/i.test(t) && /[A-Z]/.test(t) && !/[a-z]/.test(t.replace(/=/g, ""))) { const b = b32(t); if (b) out.push(b); }
  const hx = t.replace(/(?<=[0-9a-fA-F]{2})[\s:,-](?=[0-9a-fA-F]{2})/g, ""); if (/^(?:0x)?[0-9a-fA-F]{8,}$/.test(hx) && hx.replace(/^0x/, "").length % 2 === 0) out.push(Buffer.from(hx.replace(/^0x/, ""), "hex"));
  const bn = t.replace(/[\s,]/g, ""); if (/^[01]{16,}$/.test(bn) && bn.length % 8 === 0) out.push(Buffer.from(bn.match(/.{8}/g).map((x) => parseInt(x, 2))));
  if (/%[0-9a-fA-F]{2}/.test(t)) { try { out.push(Buffer.from(decodeURIComponent(t))); } catch {} }
  if (/\\(?:x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|u\{[0-9a-fA-F]+\})/.test(t)) out.push(Buffer.from(t.replace(/\\x([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\u\{?([0-9a-fA-F]{1,6})\}?/g, (_, h) => String.fromCodePoint(parseInt(h, 16))), "latin1"));
  return out;
}
const inflate = (b) => { for (const f of [zlib.gunzipSync, zlib.inflateSync, zlib.inflateRawSync, zlib.brotliDecompressSync]) { try { const r = f(b, { maxOutputLength: SET.MAX_BYTES }); if (r.length) return r; } catch {} } return null; };
/** layers(tok) -> {texts:[decoded printable strings at any depth], unreadable:bool} */
export function layers(tok, depth = 0) {
  const texts = []; let unreadable = false, any = false;
  if (depth >= SET.MAX_DEPTH) return { texts, unreadable: true, any: true };
  for (let b of candidates(tok)) { any = true; if (b.length > SET.MAX_BYTES) { unreadable = true; continue; }
    const z = inflate(b); if (z) b = z;
    if (printable(b)) { const s = b.toString("utf8"); texts.push(s); for (const t2 of s.match(/\S{8,}/g) || []) { const r = layers(t2, depth + 1); texts.push(...r.texts); if (r.unreadable) unreadable = true; } }
    else unreadable = true; }
  return { texts, unreadable, any };
}
const TOKEN = /\S*%[0-9a-fA-F]{2}\S*|(?:[01]{8}(?:[\s,]+|$)){2,}[01]{0,8}|(?:\b[0-9a-fA-F]{2}(?:[\s:,-]|\b)){4,}|(?:\\(?:x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}))+[^\s]*|[A-Za-z0-9+/_%=-]{8,}|data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g;
/** encodedSpans(text, scan, level) — scan(text)->true if the decoded text holds personal data. */
export function encodedSpans(text, scan, level = 0, { frame = false, noPath = false } = {}) {
  const out = [];
  for (const m of text.matchAll(TOKEN)) { let tok = m[0].trimEnd(); if (tok.length < SET.MIN_TOKEN) continue; let base = m.index;
    // a file path or URL is judged SEGMENT by segment (a path is words joined by "/"; a base64 blob has "/" at random). Never the whole path as one blob.
    if (/^(?:~|\.{1,2})?\/|:\/\//.test(tok) && !/^data:/i.test(tok)) { const segs = [...tok.matchAll(/[^\/\s?#&=:]+/g)]; for (const g of segs) { const t2 = g[0]; if (t2.length < SET.MIN_TOKEN || /^(?:https?|ftp|file)$/i.test(t2)) continue; const sub = encodedSpans(t2, scan, level, { frame, noPath: true }); for (const s of sub) out.push({ ...s, start: m.index + g.index + s.start, end: m.index + g.index + s.end }); } continue; }
    const span = { start: base, end: base + tok.length };
    if (/^data:[a-z]+\/[a-z0-9.+-]+;base64,/i.test(tok)) { out.push({ ...span, cls: "opaque", restore: false, src: "decode" }); continue; }   // an embedded file/image is never sent
    const r = layers(tok); if (!r.any) continue;
    if (r.texts.some((t) => scan(t))) { out.push({ ...span, cls: "encoded", restore: true, src: "decode" }); continue; }
    const hashLike = level < 2 && ((/^[0-9a-fA-F]+$/.test(tok) && SET.HASH_LENGTHS.includes(tok.length)) || /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(tok));
    const parts = tok.split(/[-_/.]+/).filter(Boolean), wordish = (p) => /^[A-Za-z]{1,}\d{0,3}$/.test(p) || /^\d{1,4}$/.test(p) || /^[0-9a-f]{6,8}$/.test(p) && /[a-z]/.test(p) && /\d/.test(p), wordlike = parts.length >= 3 && parts.filter(wordish).length / parts.length >= (tok.includes("/") ? 0.5 : 0.6);   // words, short numbers, short hashes joined by - _ / . (paths, slugs, project dirs) are not a blob; random base64 chunks are not like that   // dash/underscore-joined WORDS (paths, slugs, project dirs) are not a blob
    const b64ish = /[A-Z]/.test(tok) && /[a-z]/.test(tok) && /[0-9+/=_-]/.test(tok);   // random base64 of 24+ chars has upper AND lower case (miss odds ~1e-5); kebab/snake/lowercase identifiers and paths do not
    const padded = frame && /^[A-Za-z0-9+/]{6,}={1,2}$/.test(tok);   // on a screen OCR may corrupt one character, so a padded base64-looking token that no longer decodes is withheld
    if (r.unreadable && !r.texts.length && ((tok.length >= SET.OPAQUE_MIN && b64ish && !wordlike && entropy(tok) >= SET.OPAQUE_ENTROPY) || padded) && !hashLike) out.push({ ...span, cls: "opaque", restore: false, src: "decode" });
  }
  return out;
}
/** Whole-text transforms: PII that shows only after rot13 or reversal cannot be mapped to a span, so the send is refused. */
export function refuseReason(text, scan) {
  const rot = text.replace(/[a-z]/gi, (c) => String.fromCharCode((c <= "Z" ? 90 : 122) >= (c = c.charCodeAt(0) + 13) ? c : c - 26)), rev = [...text].reverse().join("");
  if (scan(rot) && !scan(text)) return "personal data hidden by rot13"; if (scan(rev) && !scan(text)) return "personal data hidden by reversing the text"; return null;
}

/** does this token decode (any layer) to text that holds personal data? */
export const decodesToPii = (tok, scan) => layers(tok).texts.some((t) => scan(t));

// A token made of words, short numbers and short hashes joined by - _ / . (a path, slug or project directory) is not a secret blob.
export function isWordlike(tok) {
  const parts = tok.split(/[-_/.]+/).filter(Boolean);
  const wordish = (p) => /^[A-Za-z]+\d{0,3}$/.test(p) || /^\d{1,4}$/.test(p) || (/^[0-9a-f]{6,8}$/.test(p) && /[a-z]/.test(p) && /\d/.test(p));
  return parts.length >= 3 && parts.filter(wordish).length / parts.length >= (tok.includes("/") ? 0.5 : 0.6);
}
// rot13 and reversal keep every character in a known place, so a hit in the transformed text maps back EXACTLY. Only high-precision formats are trusted through a transform.
const TRUSTED = new Set(["email", "ssn", "card", "iban", "apikey", "jwt", "privkey", "bearer", "basicauth"]);
const rot13 = (s) => s.replace(/[a-z]/gi, (c) => String.fromCharCode(c.charCodeAt(0) + (c.toLowerCase() < "n" ? 13 : -13)));
export function transformSpans(text, detect) {
  const out = [], n = [...text].length;
  if (n !== text.length) return out;
  for (const [name, t, back] of [["rot13", rot13(text), (s, e) => [s, e]], ["reversed", [...text].reverse().join(""), (s, e) => [n - e, n - s]]])
    for (const sp of detect(t)) if (TRUSTED.has(sp.cls) || (sp.cls === "idnum" && /^\d{3}-\d{2}-\d{4}$/.test(t.slice(sp.start, sp.end)))) { const [a, b] = back(sp.start, sp.end); out.push({ start: a, end: b, cls: "encoded", restore: true, via: name, src: "decode:transform" }); }
  return out;
}
