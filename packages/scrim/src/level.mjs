// level.mjs — the conservativeness dial. 0 = detectors only. 1 = + any number of 4+ digits. 2 = + any token with a digit, + capitalised words mid-sentence (names, places).
// 3 = + every capitalised word, and any frame with text goes out as reading only. Each step trades utility for fewer leaks; test/tradeoff.mjs measures both.
// regex-ok: these patterns match the FORMAT of numbers and capital letters, not meaning; names are a typed gap that only a reader (NER) closes.
import fs from "node:fs"; import { nameSpans } from "./names.mjs"; import { knownTerms } from "./config.mjs"; import { numberIsTechnical, riskBefore } from "./classify.mjs"; import path from "node:path";
export const levelNow = () => { if (process.env.SCRIM_LEVEL != null) return +process.env.SCRIM_LEVEL; try { return JSON.parse(fs.readFileSync(path.join(process.env.SCRIM_HOME || path.join(process.env.HOME, ".scrim"), "config.json"), "utf8")).level ?? 0; } catch { return 0; } };
// Street addresses and US ZIPs are a FORMAT (number + street words + street suffix), found at every level, independent of the local model.
const SUFFIX = "street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr|lane|ln|way|court|ct|place|pl|highway|hwy|parkway|pkwy|terrace|circle|square|sq|trail|trl|row|manor|manors|crossing|heights|ridge|trace|alley|cove|grove|hills|village|mews|gardens";
const ADDR = new RegExp(`(?<![\\w/.-])\\d{1,6}\\s+(?:[A-Za-z0-9.'’-]+\\s+){0,4}?(?:${SUFFIX})\\b\\.?(?:,?\\s*(?:apt|suite|ste|unit|#)\\s*[\\w-]+)?`, "gi");
const ZIP = /\b[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/g, POBOX = /\bP\.?\s?O\.?\s+Box\s+\d+\b/gi;
// LABELLED values: a value that follows a label which says what it is, and whose own content fits (an address has a number and words; an id has letters/digits).
const ADDR_LABEL = /(?:\b(?:shipping|billing|mailing|home|residential|street|postal|property)\s+address|\baddress|residing at|resides at|located at|lives at)[*|\s:"'=-]{0,8}([^\n"<|]{6,90})/gi;
const ID_LABEL = /(?<![a-z])(?:customer|patient|employee|member|account|policy|claim|medical\s+record|mrn|licen[sc]e|passport|badge|student|driver|vin|plate|docket|tax|ein|itin)[\s_.-]*(?:id|number|no\.?|num|#|code)?[\s:#="'_-]{0,6}([A-Za-z]{0,4}[-_]?\d[\w-]{2,20})/gi;
// OBFUSCATION: "jane dot doe at gmail dot com", "jane.doe [at] gmail [dot] com" and digits spaced apart. Over-aliasing is intended: a false hit costs an alias, a miss costs a value.
const SD = String.raw`(?:\s*\.\s*|\s+dot\s+|\s*[\[\(\{]\s*(?:dot|\.)\s*[\]\)\}]\s*)`, SA = String.raw`(?:\s*@\s*|\s+at\s+|\s*[\[\(\{]\s*(?:at|@)\s*[\]\)\}]\s*)`, TLD = "com|net|org|edu|gov|io|co|us|uk|de|fr|ca|au|info|biz|me|app|dev|ai|ch|nl|se|jp";
const OBF_EMAIL = new RegExp(`[A-Za-z0-9_%+-]+(?:${SD}[A-Za-z0-9_%+-]+)*${SA}[A-Za-z0-9-]+(?:${SD}[A-Za-z0-9-]+)*?${SD}(?:${TLD})\\b`, "gi"), SPACED = /(?<![\d.])\d(?:[ \t\u00a0.\-]{1,3}\d){6,}(?!\d)/g;
function obfuscated(text) {
  const out = [];
  for (const m of text.matchAll(OBF_EMAIL)) if (/\s+(?:dot|at)\s+|[\[\(\{]\s*(?:dot|at)/i.test(m[0])) out.push({ start: m.index, end: m.index + m[0].length, cls: "email", restore: true, src: "deobfuscate" });
  for (const m of text.matchAll(SPACED)) if (/[ \t\u00a0]/.test(m[0])) out.push({ start: m.index, end: m.index + m[0].length, cls: "num", restore: true, src: "deobfuscate" });
  return out;
}
function labelled(text) {
  const out = obfuscated(text);
  for (const m of text.matchAll(ADDR_LABEL)) { const v = m[1].replace(/[\s,.;]+$/, ""), at = m.index + m[0].indexOf(m[1]);
    if (/\d/.test(v) && /[A-Za-z]{3}/.test(v) && !/@|:\/\/|[\\/]/.test(v) && v.split(/\s+/).length <= 14) out.push({ start: at, end: at + v.length, cls: "address", restore: true, src: "labelled:address" }); }
  for (const m of text.matchAll(ID_LABEL)) { const v = m[1], at = m.index + m[0].lastIndexOf(v);
    if ((v.match(/\d/g) || []).length >= 2 && !/\d{4}-\d{2}-\d{2}/.test(v) && !/^\d+\.\d+/.test(v)) out.push({ start: at, end: at + v.length, cls: "idnum", restore: true, src: "labelled:id" }); }
  return out;
}
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
let knownRe = null;
function known(text) {
  if (!knownRe) knownRe = knownTerms().map((k) => ({ re: new RegExp(`(?<![A-Za-z0-9])${esc(k.term)}(?![A-Za-z0-9])`, "gi"), cls: k.cls }));
  const out = []; for (const { re, cls } of knownRe) { re.lastIndex = 0; for (const m of text.matchAll(re)) out.push({ start: m.index, end: m.index + m[0].length, cls, restore: true, src: "owner:known" }); } return out;
}
export function levelSpans(text, level, learned = null) {
  const out = [...labelled(text), ...known(text), ...nameSpans(text, learned)];
  for (const re of [ADDR, ZIP, POBOX]) for (const m of text.matchAll(re)) out.push({ start: m.index, end: m.index + m[0].length, cls: "address", restore: true, src: "rule:address" });
  // Level 1: a number is personal when it LOOKS like an identifier (7+ digits that are not a version/ip/date/size) or when a risk noun in front of it says so (card ending 4242, customer id 88213).
  // Short numbers with no such noun (years, ports, line numbers, counts) are left alone: the burden of proof is on the number being an identifier. Level 2 flags every digit-bearing token.
  if (level >= 1) for (const m of text.matchAll(/(?:\d[\s.\-()]?){4,}/g)) { const end = m.index + m[0].trimEnd().length, digits = m[0].replace(/\D/g, "").length, tech = numberIsTechnical(text, m.index, end);
    if (tech) continue;
    if (digits >= 7 || riskBefore(text, m.index)) out.push({ start: m.index, end, cls: "num", restore: true, src: "rule:number" }); }
  if (level >= 2) for (const m of text.matchAll(/[^\s]*\d[^\s]*/g)) out.push({ start: m.index, end: m.index + m[0].length, cls: "num", restore: true, src: "rule:number" });
  if (level >= 2) {   // runs of capitalised words not at a sentence start (level 3: at any start)
    for (const m of text.matchAll(/(?:\b[A-Z][a-z]+\.?)(?:[ ](?:\b[A-Z][a-z]+\.?|[A-Z]{2,}))*/g)) {
      const before = text.slice(0, m.index).trimEnd(), atStart = before === "" || /[.!?:]$/.test(before) || text[m.index - 1] === "\n";
      if (level >= 3 || !atStart) out.push({ start: m.index, end: m.index + m[0].replace(/\.$/, "").length, cls: "name", restore: true, src: "rule:capitalised" });
      else if (m[0].includes(" ")) { const i = m[0].indexOf(" "); out.push({ start: m.index + i + 1, end: m.index + m[0].length, cls: "name", restore: true, src: "rule:capitalised" }); }  // "Draft Jane Doe": keep the verb
    }
  }
  return out;
}
