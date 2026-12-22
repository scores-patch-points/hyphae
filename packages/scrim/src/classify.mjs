// classify.mjs — decide what a flagged string really IS before it is treated as personal. A model (or a regex) only NOMINATES; these checks DISPOSE (Elinor's discipline).
// Every list here is a hand-set TYPED GAP (rule 13) kept short and named; each can be replaced by evidence from the record (see docs/CLASSIFY-ELINOR.md).
// regex-ok: these test the FORM of addresses/emails/numbers, not meaning.
const STREET = /\b(?:street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr|lane|ln|way|court|ct|place|pl|highway|hwy|parkway|pkwy|terrace|circle|suite|ste|apt|apartment|unit|box)\b\.?/i;
// An ADDRESS is a street address: a number AND a street word (or a PO box / ZIP after a state). A city, county, river, building, browser, path, URL, UUID or version has no street word.
export const isStreetAddress = (s) => /\d/.test(s) && STREET.test(s) && !/[\\/]{1}[\w.-]+[\\/]|:\/\//.test(s) && !/^[\w.-]+\.(?:m?js|ts|py|json|md)$/i.test(s);
// RFC 2606 reserved example domains/TLDs and RFC 2142-style role mailboxes are not a person's address.
const RESERVED = /(?:^|\.)(?:example\.(?:com|net|org)|localhost|test|example|invalid)$/i, ROLE = /^(?:no-?reply|do-?not-?reply|donotreply|info|support|help|hello|admin|root|security|abuse|postmaster|webmaster|noc|sales|contact|team|billing|press)$/i;
export const isPlaceholderEmail = (e) => { const [l, d] = e.toLowerCase().split("@"); return !!d && (RESERVED.test(d) || ROLE.test(l) || /^(?:foo|bar|baz|user|test|name|you|someone|your\.?name|email)$/.test(l) && /^(?:foo|bar|baz|test|example|domain|company|email|mail)\.(?:com|net|org)$/.test(d)); };
// NANP numbers 555-0100..0199 are reserved for fiction.
export const isFictionPhone = (s) => /(?:^|\D)555[-. ]?01\d\d(?:\D|$)/.test(s);
// A technical NUMBER: it quantifies a technical noun or is part of a version, address, date, time or size. These words are the hand-set part.
const TECH_BEFORE = /\b(?:port|line|lines|row|rows|col|column|page|step|steps|version|ver|v|release|tests?|passes|pass|fails?|failed|errors?|tokens?|chars?|bytes?|seconds?|secs?|ms|minutes?|hours?|days?|weeks?|years?|in|since|by|until|before|after|seed|draws?|count|size|limit|budget|max|min|top|rank|http|status|code|exit|pid|build|commit|issue|pr|pull|number|n|k|x)\s*[:=#]?\s*$/i;
const TECH_AFTER = /^\s*(?:tests?|pass(?:es)?|fails?|errors?|tokens?|chars?|bytes?|kb|mb|gb|tb|ms|s|sec|seconds?|minutes?|hours?|days?|edits?|files?|lines?|rows?|items?|users?|calls?|requests?|words?|%|percent|px|em|rem|fps|hz|x\b)/i;
// A RISK noun makes a short number identifying (card ending 4242, customer id 88213, PIN, member, policy, license...).
const RISK_BEFORE = /(?<![a-z])(?:account|acct|card|ending|last\s*4|id|ids|ssn|social|pin|member|policy|license|licence|passport|phone|tel|cell|mobile|fax|zip|postal|routing|iban|claim|docket|customer|patient|mrn|badge|employee|student|birth|dob|born|record|mrn|plate|registration|vin|serial|device|imei|swift|tax|ein|itin|national|driver|dl|bank|routing)[^.\n]{0,24}$/i;   // no trailing boundary: customer_id, employeeId, acct# all count
const deCamel = (s) => s.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_]+/g, " ");
export const riskBefore = (text, start) => RISK_BEFORE.test(deCamel(text.slice(Math.max(0, start - 28), start)));
export function numberIsTechnical(text, start, end) {
  const before = text.slice(Math.max(0, start - 28), start), after = text.slice(end, end + 18), tok = text.slice(start, end);
  if (RISK_BEFORE.test(deCamel(before))) return false;                                   // a risk noun wins
  if (/^(?:19|20)\d\d$/.test(tok)) return true;                                 // a year
  { const d = tok.replace(/\D/g, ""); if (/^\d+$/.test(tok) && ((d.length === 10 && d[0] === "1") || (d.length === 13 && d[0] === "1"))) return true; }   // unix seconds/millis: a US phone number cannot start with 1
  { const g = tok.split("-"); if (g.length === 2 && g.every((x) => /^\d{3,5}$/.test(x)) && !(g[0].length === 3 && g[1].length === 4) && g[0].length + g[1].length <= 9) return true; }   // a range or pair (1000-100), not a 3-4 local phone number
  if (/^\d{1,2}[.:]\d{1,2}([.:]\d{1,4})*$/.test(tok) || /\d+\.\d+\.\d+/.test(text.slice(Math.max(0, start - 2), end + 8))) return true; // version / ip / time
  if (/\d{4}-\d{2}-\d{2}/.test(text.slice(Math.max(0, start - 1), end + 8)) || /[#]/.test(text.slice(Math.max(0, start - 1), start))) return true; // date / hex colour
  if (/[$€£]\s*$/.test(before) || /^\s*(?:usd|eur|dollars?)/i.test(after)) return true; // money
  if (TECH_BEFORE.test(before) || TECH_AFTER.test(after)) return true;
  if (/\d,\d{3}\b/.test(text.slice(Math.max(0, start - 1), end + 4)) && tok.replace(/,/g, "").length <= 9) return true; // 2,620
  return false;
}
// A NAME candidate must look like one: capitalised tokens only, no digits/slashes/dots-in-the-middle, at most 4 tokens.
export const looksLikeName = (s) => { const t = s.trim().split(/\s+/); return t.length >= 1 && t.length <= 4 && t.every((w) => /^[A-Z][\p{L}'’.-]*$/u.test(w)) && !/\d|[\\/@:]/.test(s); };

// Canonical placeholder people (hand-set typed gap): never a real person's data.
export const PLACEHOLDER_NAMES = new Set(["john doe", "jane doe", "john smith", "jane smith", "joe bloggs", "john q. public", "foo bar", "alice", "bob", "charlie", "mallory", "eve"]);
