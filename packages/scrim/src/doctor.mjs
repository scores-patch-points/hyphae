#!/usr/bin/env node
import fs from "node:fs"; import { spawnSync } from "node:child_process"; import path from "node:path";
const ok = (b) => (b ? "ok " : "GAP"); const has = (c) => spawnSync("which", [c]).status === 0, e = (k) => !!process.env[k] && fs.existsSync(process.env[k]);
const faces = process.env.SCRIM_FACES || new URL("./faces", import.meta.url).pathname;
import { applyConfig, home } from "./config.mjs"; applyConfig();
console.log([`config: ${home()}/config.json`,`ok  PII detectors: ${process.env.SCRIM_PII ? "handed in (SCRIM_PII)" : "built-in baseline (pii-basic.mjs); hand in a stronger module with SCRIM_PII"}`, `${ok(e("SCRIM_LOOK"))} SCRIM_LOOK (screen reader, handed in)`, `${ok(has("tesseract"))} tesseract`, `${ok(has("ffmpeg"))} ffmpeg`, `${ok(fs.existsSync(faces))} faces binary (swiftc src/faces.swift -o src/faces)`,
 `${ok(fs.existsSync(process.env.SCRIM_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"))} chrome (paints proxy labels)`,
 `${ok(!!process.env.SCRIM_PY && !!process.env.SCRIM_FACE_MODEL && fs.existsSync(process.env.SCRIM_FACE_MODEL || ""))} MediaPipe faces (SCRIM_PY + SCRIM_FACE_MODEL; falls back to Apple Vision, which missed drawn faces)`, `${process.env.SCRIM_NER ? "ok " : "off"} local-model name detector (SCRIM_NER=${process.env.SCRIM_NER || "unset"})`, "GAP face match tolerance FACE_TOL=0.12 is hand-set, not measured", "GAP photo detector cells (RICH/SD/MIN_CELLS) are hand-set; wholly flat pictures are not seen"].join("\n"));
