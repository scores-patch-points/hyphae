// syntax.mjs — every source and test file must compile. (A line comment dropped into the middle of a line has silently disabled code here more than once.)
import fs from "node:fs"; import path from "node:path"; import { spawnSync } from "node:child_process";
const root = new URL("..", import.meta.url).pathname; let bad = 0, n = 0;
for (const dir of ["src", "test", "bin"]) for (const f of fs.readdirSync(path.join(root, dir))) { const p = path.join(root, dir, f); if (!fs.statSync(p).isFile() || !/\.mjs$|^scrim$/.test(f)) continue; n++;
  const src = fs.readFileSync(p, "utf8"); const tmp = path.join(fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "syn-")), f.endsWith(".mjs") ? f : f + ".mjs"); fs.writeFileSync(tmp, src.replace(/^#!.*\n/, ""));
  const r = spawnSync("node", ["--check", tmp], { encoding: "utf8" }); if (r.status !== 0) { bad++; console.log("FAIL " + dir + "/" + f + "  " + (r.stderr.split("\n").find((l) => /Error/.test(l)) || "").slice(0, 100)); } fs.rmSync(path.dirname(tmp), { recursive: true }); }
console.log(`${n - bad}/${n} files compile`); process.exit(bad ? 1 : 0);
