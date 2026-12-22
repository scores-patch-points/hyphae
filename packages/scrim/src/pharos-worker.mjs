// pharos-worker.mjs — writes entries off the gateway's request path (a weave re-reads the log view, ~100 ms on a 10k-entry log). The main thread has ALREADY refused any entry holding a real value.
import { parentPort } from "node:worker_threads"; import { openDoor } from "./pharos.mjs";
const door = await openDoor(); parentPort.postMessage({ ready: true, on: door.on, why: door.why, log: door.log, file: door.file });
parentPort.on("message", (input) => { const e = door.weave(input); if (!e) parentPort.postMessage({ refused: door.counts.lastReason, kind: input.kind }); });
