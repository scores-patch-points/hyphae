// names.mjs — MECHANICAL person-name finding. No model, no size cap, linear in the text. Three sources, none of them a guess about a string's "keys":
//   1  a gazetteer of given names and surnames (public frequency lists the owner supplies; SCRIM_NAMES_DIR) assembled into "First Last" / "Dr. Last" / "Last, First" by position rules
//   2  LEARNED names: every name this system has ever sealed (from any source) is matched by exact text everywhere afterwards, whole and by its distinctive parts (vault.names)
//   3  the owner's known identifiers (config.mjs knownTerms), handled in level.mjs
// Over-aliasing is intended. Hand-set (typed gaps): the surname count floor, honorifics, particles, the "common word" test (system dictionary).
// regex-ok: these test capitalisation and word shape of tokens, not meaning.
import fs from "node:fs"; import path from "node:path";
let G = null, S = null, SS = null, COMMON = null, dirUsed = null;
const dir = () => process.env.SCRIM_NAMES_DIR || "";
function load() {
  if (G && dirUsed === dir()) return true; dirUsed = dir(); G = S = null; if (!dir()) return false;
  try { G = new Set(fs.readFileSync(path.join(dir(), "given.txt"), "utf8").split("\n").filter(Boolean)); S = new Set(fs.readFileSync(path.join(dir(), "surnames.txt"), "utf8").split("\n").filter(Boolean)); try { SS = new Set(fs.readFileSync(path.join(dir(), "surnames-strong.txt"), "utf8").split("\n").filter(Boolean)); } catch { SS = null; } } catch { G = S = null; return false; }
  if (!COMMON) { COMMON = new Set(); try { for (const w of fs.readFileSync("/usr/share/dict/words", "utf8").split("\n")) if (/^[a-z]{2,}$/.test(w)) COMMON.add(w); } catch {} }
  return true;
}
export const namesReady = () => load();
export const isCommonWord = (t) => { load(); return !!COMMON && COMMON.has(t.toLowerCase()); };
const CALENDAR = new Set("january february march april may june july august september october november december monday tuesday wednesday thursday friday saturday sunday".split(" "));   // typed gap: English only
const HONOR = new Set(["dr", "mr", "mrs", "ms", "miss", "mx", "prof", "professor", "sir", "dame", "rev", "hon", "judge", "officer", "det", "detective", "sgt", "lt", "capt", "cpt", "gen", "col", "sen", "rep", "gov", "pres", "fr", "sr", "br"]);
const PARTICLE = new Set(["de", "del", "della", "di", "da", "van", "von", "der", "den", "la", "le", "bin", "ibn", "al", "el", "st", "mac", "mc", "o"]);
const TOK = /(?<![\p{L}\p{N}_])\p{Lu}[\p{L}'’]*(?:-\p{Lu}[\p{L}'’]*)?\.?(?![\p{L}\p{N}_])/gu;
/** names(text, learned) -> spans {start,end,cls:"name"}; learned = {full:Set, tok:Set} from the vault (may be null). */
export function nameSpans(text, learned = null) {
  const out = []; if (!load() && !learned) return out;
  // runs of capitalised tokens separated by one space (or space + a lowercase particle + space)
  const stripP = (w) => w.replace(/['’]s$/i, "");   // "Code's" is "Code": a possessive must not hide a dictionary word
  const NAMEISH_CAMEL = /^(?:Mc|Mac|De|Di|Da|Du|Van|Von|La|Le|O['’]|Al|El|Ibn)[A-Z]/;
  const toks = [...text.matchAll(TOK)].map((m) => { const raw = m[0].replace(/\.$/, ""); return { s: m.index, e: m.index + stripP(raw).length, raw: m[0], t: stripP(raw).toLowerCase(), dot: m[0].endsWith("."), caps: raw.length > 1 && raw === raw.toUpperCase() && /\p{L}/u.test(raw), camel: /[\p{Ll}][\p{Lu}]/u.test(raw.slice(1)) && !NAMEISH_CAMEL.test(raw) }; })
    .filter((k) => !k.camel && !/(?:n['’]t|['’](?:m|re|ve|ll|d))$/i.test(k.raw.replace(/\.$/, "")) && (!k.caps || (G && (G.has(k.t) || S.has(k.t)))));   // code identifiers (CamelCase) and ALL-CAPS words (headings, constants) are not names unless the lists know them
  const runs = []; let cur = [];
  for (let i = 0; i < toks.length; i++) { const k = toks[i], p = cur.at(-1); const gap = p ? text.slice(p.dot ? p.e + 1 : p.e, k.s) : null, dotOk = !p || !p.dot || p.t.length <= 2 || HONOR.has(p.t);
    if (p && dotOk && (gap === " " || gap === "  ")) cur.push(k); else if (p && dotOk && /^ (?:[a-z]{1,4}) $/.test(gap || "") && PARTICLE.has(gap.trim())) cur.push(k); else { if (cur.length) runs.push(cur); cur = [k]; } }
  if (cur.length) runs.push(cur);
  const isG = (t) => !!G && G.has(t), isS = (t) => !!S && S.has(t), common = (t) => !!COMMON && COMMON.has(t);
  for (const run of runs) {
    const n = run.length;
    for (let i = 0; i < n;) {
      let took = 0;
      // learned: longest exact window first (whole names the system has sealed before)
      if (learned) for (let L = Math.min(4, n - i); L >= 1 && !took; L--) { const key = run.slice(i, i + L).map((x) => x.t).join(" "); if (learned.full.has(key) || (L === 1 && learned.tok.has(key))) { out.push({ start: run[i].s, end: run[i + L - 1].e, cls: "name", restore: true, src: "names:learned" }); took = L; } }
      if (!took && G) {
        const a = run[i];
        if (HONOR.has(a.t) && (a.dot || i + 1 < n) && i + 1 < n) { const L = Math.min(3, n - i - 1); out.push({ start: a.s, end: run[i + L].e, cls: "name", restore: true, src: "names:gazetteer" }); took = L + 1; }   // Dr. Elena Rossi
        else for (let L = Math.min(4, n - i); L >= 2 && !took; L--) {
          const w = run.slice(i, i + L), f = w[0].t, l = w.at(-1).t, mid = w.slice(1, -1);
          if (w[0].raw.replace(/\.$/, "").length < 2) continue;   // a first name is never one letter ("A RISK", "B's REACH"); initials belong in the middle
          // A: known given name + known surname.  B: known given name + an unknown, non-dictionary last word (a surname the lists lack).  C: an unknown, non-dictionary first word + known surname.
          const strongS = (t) => !SS || SS.has(t);   // without the strong list the old behaviour stays
          const A = isG(f) && isS(l) && (!common(l) || strongS(l)) && !(common(f) && common(l)), B = isG(f) && !common(f) && !common(l) && !isG(l) && !HONOR.has(l), C = !common(f) && !isG(f) && isS(l) && !common(l);   // C: an unknown first word needs a non-dictionary surname
          if (CALENDAR.has(f) || CALENDAR.has(l) || w.some((x) => CALENDAR.has(x.t))) continue;
          if ((A || B || C) && mid.every((x) => isG(x.t) || isS(x.t) || x.t.length <= 2 || PARTICLE.has(x.t) || !common(x.t))) { out.push({ start: w[0].s, end: w.at(-1).e, cls: "name", restore: true, src: "names:gazetteer" }); took = L; } }
      }
      i += took || 1;
    }
  }
  // "Last, First": two known names around a comma
  if (G) for (const m of text.matchAll(/(?<![\p{L}\p{N}_])(\p{Lu}[\p{L}'’-]+), (\p{Lu}[\p{L}'’-]+)(?![\p{L}\p{N}_])/gu)) if (S.has(m[1].toLowerCase()) && G.has(m[2].toLowerCase()) && !CALENDAR.has(m[1].toLowerCase()) && !CALENDAR.has(m[2].toLowerCase()) && !(isCommonWord(m[1]) && isCommonWord(m[2]))) out.push({ start: m.index, end: m.index + m[0].length, cls: "name", restore: true, src: "names:gazetteer" });
  return out;
}
