#!/usr/bin/env node
// name.mjs --vault V.json FACE_1 "Pat"   give a face referent YOUR pseudonym (use a nickname, not a real name: it is sent to the agent)
import { Vault } from "./vault.mjs"; const a = process.argv.slice(2); const i = a.indexOf("--vault"); const v = new Vault(a.splice(i, 2)[1]); v.name(a[0], a[1]); console.log(a[0], "->", a[1]);
