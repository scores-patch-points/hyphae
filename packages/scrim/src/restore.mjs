#!/usr/bin/env node
// restore.mjs --vault V.json < agent_reply.txt  — swaps proxies back to real values LOCALLY, just before an action runs.
import fs from "node:fs"; import { Vault } from "./vault.mjs";
const a = process.argv.slice(2); const v = new Vault(a[a.indexOf("--vault") + 1]);
process.stdout.write(v.restore(fs.readFileSync(0, "utf8")));
