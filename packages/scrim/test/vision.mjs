// vision.mjs — faces and pictures. SYNTHETIC fixtures only (drawn SVG faces, a generated smooth picture); no real photos. Needs SCRIM_PY (python with mediapipe), SCRIM_FACE_MODEL, SCRIM_FACES=src/faces-mp, SCRIM_PII, SCRIM_LOOK.
// Expects: face-a twice -> same referent, face-b -> another; both text-only with no frame.png; smooth picture -> text-only; colourful UI -> frame (no false alarm).
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { execFileSync } from "node:child_process";
const T = fs.mkdtempSync(path.join(os.tmpdir(), "scrim-v-")), BIN = new URL("../bin/scrim.mjs", import.meta.url).pathname, FX = new URL("./fixtures/", import.meta.url).pathname, CH = process.env.SCRIM_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const shot = (n, w, h) => { for (let k = 0; k < 4; k++) { try { return shot1(n, w, h); } catch (e) { if (k === 3) throw e; } } };
const shot1 = (n, w, h) => { const o = path.join(T, n + ".png"); execFileSync(CH, ["--headless=new", "--disable-gpu", "--hide-scrollbars", `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), "p-"))}`, `--window-size=${w},${h}`, `--screenshot=${o}`, "file://" + FX + n + ".html"], { stdio: "ignore" }); return o; };
const env = { ...process.env, SCRIM_HOME: T, SCRIM_CONFIG: process.env.SCRIM_CONFIG || path.join(process.env.HOME, ".scrim", "config.json") }, run = (f) => execFileSync(BIN, ["gate", f, "describe"], { env, stdio: "pipe" });
const A = shot("face-a", 500, 500), B = shot("face-b", 500, 500), P = shot("picture-smooth", 620, 520), U = shot("ui-colourful", 700, 300);
for (const f of [A, A, B, P, U]) run(f);
const log = fs.readFileSync(path.join(T, "outbox", "prompt-log.jsonl"), "utf8").trim().split("\n").map((x) => JSON.parse(x));
const want = [["face-a #1", (e) => e.mode === "text-only" && e.frame_faces?.[0] === "FACE_1"], ["face-a again: same referent", (e) => e.frame_faces?.[0] === "FACE_1"], ["face-b: new referent", (e) => e.frame_faces?.[0] === "FACE_2"], ["smooth picture: text-only", (e) => e.mode === "text-only" && e.frame_image_regions >= 1], ["colourful UI: still a frame", (e) => e.mode === "frame" && !e.frame_image_regions]];
let bad = 0; want.forEach(([n, f], i) => { const ok = f(log[i]); if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + n); });
const noPixels = [0, 1, 2, 3].every((i) => !fs.existsSync(path.join(T, "outbox", log[i].n, "frame.png"))); console.log((noPixels ? "PASS " : "FAIL ") + "no frame.png for any face/picture entry"); if (!noPixels) bad++;
fs.rmSync(T, { recursive: true }); process.exit(bad ? 1 : 0);
