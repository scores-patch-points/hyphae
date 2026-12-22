// decide.mjs — Penelope decides. The port keeps her contract; a handed-in judge replaces it; sources, standing and recording are checked.
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { applyConfig } from "../src/config.mjs"; applyConfig(); process.env.SCRIM_NER = "";
const { judgePort, decide, summarise, standsToDeny, useHandedInJudge, judgeBy } = await import("../src/decide.mjs");
let bad = 0; const ok = (n, c, x = "") => { if (!c) bad++; console.log((c ? "PASS " : "FAIL ") + n + (x ? "  " + x : "")); };
const t = (s, p) => ({ source: s, polarity: p });
ok("no saying -> unheard", judgePort([]).state === "unheard");
ok("one source -> waiting (removing it changes the verdict)", judgePort([t("regex", "affirm")]).state === "waiting");
ok("two agreeing sources -> held (survives removing any one)", judgePort([t("regex", "affirm"), t("model", "affirm")]).state === "held");
ok("the SAME source twice still counts once -> waiting", judgePort([t("regex", "affirm"), t("regex", "affirm")]).state === "waiting");
ok("both sides -> contested", judgePort([t("regex", "affirm"), t("classify:x", "deny")]).state === "contested");
ok("two denials -> refused", judgePort([t("a", "deny"), t("b", "deny")]).state === "refused");
ok("the owner's standing: owner/classify denials stand, a detector's does not", standsToDeny("owner:allow-list") && standsToDeny("classify:wordlike") && !standsToDeny("detector:pii") && !standsToDeny("names:gazetteer"));
const D = decide([{ start: 0, end: 5, cls: "email", src: "detector:pii" }, { start: 0, end: 5, cls: "email", src: "decode" }, { start: 10, end: 14, cls: "num", src: "rule:number", deny: "classify:technical" }, { start: 20, end: 25, cls: "name", src: "names:gazetteer", deny: "detector:other" }, { start: 30, end: 33, cls: "name", src: "model:ner" }]);
ok("two detectors on one span corroborate: held, sealed", D[0].state === "held" && D[0].action === "seal" && D[0].affirm.length === 2);
ok("a trusted denial on a contested span keeps it (not sealed)", D[2].state === "contested" && D[2].action === "keep");
ok("an UNtrusted denial does not stop a seal (over-alias)", D[3].state === "contested" && D[3].action === "seal");
ok("a lone reading seals as waiting", D[4].state === "waiting" && D[4].action === "seal");
const s = summarise(D); ok("the record counts states, sources and refusers, with no value in it", s.sealed === 4 && s.kept === 1 && s.refused_by["classify:technical"] === 1 && !JSON.stringify(s).includes("@"), JSON.stringify(s.by_state));
// through the real path
const { Vault } = await import("../src/vault.mjs"), { sanitizePrompt } = await import("../src/sanitize.mjs"), v = new Vault(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "scrim-d-")), "v.json"));
let r = await sanitizePrompt("Mail rebecca.thornton@gmail.com about port 8080 and send to jane.doe@example.org", v, 1, { ner: false });
ok("sanitize: the email stands (a source affirmed, nobody trusted denied)", /EMAIL_\d/.test(r.sent) && !r.sent.includes("rebecca.thornton"), r.sent);
ok("sanitize: the placeholder email is kept because classify:placeholder-email denied it, and the verdict says so", r.sent.includes("jane.doe@example.org") && r.decisions.some((d) => d.denied === "classify:placeholder-email" && d.action === "keep"));
ok("sanitize: the decision summary names who refused", r.decision.refused_by["classify:placeholder-email"] === 1 && r.decision.judge === "port", JSON.stringify(r.decision.refused_by));
// a handed-in judge REPLACES the port, and its state drives the action
const mod = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "scrim-dj-")), "judge.mjs"); fs.writeFileSync(mod, 'export const judge = () => ({ state: "refused", direction: "deny", without: [] });');
process.env.SCRIM_PENELOPE_JUDGE = mod; await useHandedInJudge(); r = await sanitizePrompt("Mail rebecca.thornton@gmail.com", v, 1, { ner: false });
ok("a handed-in judge replaces the port (and the record says so)", judgeBy() === "Penelope (handed in)" && r.decision.judge === "Penelope (handed in)");
ok("...and its verdict drives the action: 'refused' means the span is NOT sealed", r.sent.includes("rebecca.thornton@gmail.com") && r.decision.sealed === 0);
delete process.env.SCRIM_PENELOPE_JUDGE; process.exit(bad ? 1 : 0);
