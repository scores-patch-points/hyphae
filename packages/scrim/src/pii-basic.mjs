// pii-basic.mjs — the BUILT-IN baseline detectors, so scrim works with nothing handed in. Same contract as a handed-in module (SCRIM_PII replaces this one):
//   detectPII(text) -> [{ start, end, cls, restore }]   resolve(spans) -> non-overlapping spans, longest first   deobfuscate(text) -> text with "[at]", "dot" and spaced digits undone
// Baseline, not complete: it knows FORMS (email, phone, SSN, card with Luhn, IBAN with mod 97, IPv4, keys, tokens, URL credentials, home directories). It does not know NAMES (see names.mjs and the
// local model) and it does not read meaning. Every threshold here is hand-set and a typed gap (nexus rule 13); the classifier checks in classify.mjs decide what a hit really is.
// regex-ok: every pattern below matches a FORMAT, never language.
const luhn = (s) => { const d = s.replace(/\D/g, ""); if (d.length < 13 || d.length > 19) return false; let sum = 0, alt = false; for (let i = d.length - 1; i >= 0; i--) { let n = +d[i]; if (alt) { n *= 2; if (n > 9) n -= 9; } sum += n; alt = !alt; } return sum % 10 === 0; };
const mod97 = (s) => { const r = (s.slice(4) + s.slice(0, 4)).toUpperCase().replace(/[A-Z]/g, (c) => c.charCodeAt(0) - 55); let rem = 0; for (const ch of r) rem = (rem * 10 + +ch) % 97; return rem === 1; };
const ssnOk = (s) => { const [a, b, c] = s.split("-"); return a !== "000" && a !== "666" && a[0] !== "9" && b !== "00" && c !== "0000"; };
const entropy = (s) => { const f = {}; for (const c of s) f[c] = (f[c] || 0) + 1; return -Object.values(f).reduce((a, n) => a + (n / s.length) * Math.log2(n / s.length), 0); };
const D = [
  ["email", /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, true],
  ["urlcred", /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@[^\s/]+/gi, false],
  ["privkey", /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, false],
  ["jwt", /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, false],
  ["bearer", /\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/g, false],
  ["apikey", /\b(?:sk-(?:ant-)?[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[baprs]-[A-Za-z0-9-]{10,})/g, false],
  ["secretkv", /\b(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)["']?\s*[:=]\s*["']?([^\s"'<>]{6,})/gi, false, 1],
  ["homedir", /(?:\/Users|\/home)\/([A-Za-z0-9._-]+)/g, false, 1],
  ["ipv4", /(?<![\d.])(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}(?![\d.])/g, true],
  ["hextoken", /(?<![0-9A-Za-z])[0-9a-fA-F]{32,}(?![0-9A-Za-z])/g, false],
  ["b64token", /(?<![A-Za-z0-9+/_-])[A-Za-z0-9+/_-]{40,}={0,2}(?![A-Za-z0-9+/_=-])/g, false],
];
export function detectPII(text) {
  const out = [];
  for (const [cls, re, restore, grp] of D) for (const m of text.matchAll(re)) {
    let s = m.index, e = m.index + m[0].length; if (grp) { const g = m[grp]; if (g == null) continue; s = m.index + m[0].lastIndexOf(g); e = s + g.length; }
    if (cls === "b64token" && !(/[A-Z]/.test(m[0]) && /[a-z]/.test(m[0]) && /\d/.test(m[0])) ) continue;   // a long run of one case or no digits is prose or a slug, not a token
    out.push({ start: s, end: e, cls, restore: !!restore });
  }
  for (const m of text.matchAll(/(?<![\d-])\d{3}-\d{2}-\d{4}(?![\d-])/g)) if (ssnOk(m[0])) out.push({ start: m.index, end: m.index + m[0].length, cls: "idnum", restore: false });
  for (const m of text.matchAll(/(?<![\d-])(?:\d[ -]?){12,18}\d(?![\d-])/g)) if (luhn(m[0])) out.push({ start: m.index, end: m.index + m[0].length, cls: "card", restore: false });
  for (const m of text.matchAll(/\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,4})?\b/g)) if (mod97(m[0].replace(/ /g, ""))) out.push({ start: m.index, end: m.index + m[0].length, cls: "iban", restore: false });
  for (const m of text.matchAll(/(?<![\d])(?:\+\d{1,3}[\s.-]?)?(?:\(\d{3}\)\s?|\d{3}[\s.-])\d{3}[\s.-]\d{4}(?!\d)/g)) out.push({ start: m.index, end: m.index + m[0].length, cls: "phone", restore: true });
  for (const m of text.matchAll(/(?<![A-Za-z0-9+/_-])[A-Za-z0-9+/_-]{20,39}(?![A-Za-z0-9+/_-])/g)) { const t = m[0]; if (/[A-Z]/.test(t) && /[a-z]/.test(t) && /\d/.test(t) && entropy(t) >= 4.0) out.push({ start: m.index, end: m.index + t.length, cls: "entropy", restore: false }); }
  return out;
}
export function resolve(spans) {
  const s = [...spans].sort((a, b) => a.start - b.start || b.end - a.end), out = [];
  for (const x of s) { const l = out.at(-1); if (l && x.start < l.end) { if (x.end - x.start > l.end - l.start) out[out.length - 1] = x; } else out.push(x); }
  return out;
}
export function deobfuscate(text) {
  return text.replace(/\s*[\[\(\{]\s*at\s*[\]\)\}]\s*/gi, "@").replace(/\s*[\[\(\{]\s*dot\s*[\]\)\}]\s*/gi, ".").replace(/(?<=\w)\s+at\s+(?=\w+\s+dot\s+\w)/gi, "@").replace(/(?<=\w)\s+dot\s+(?=\w)/gi, ".")
    .replace(/(?<=\d)[ \t]+(?=\d)/g, "").replace(/(?<=\d)[ \t]*-[ \t]*(?=\d)/g, "-");
}
