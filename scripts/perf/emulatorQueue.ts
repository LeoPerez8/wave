import { emulatorPid } from "./hostLoad.ts";
import { DatabaseSync } from "node:sqlite";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const lease = 30 * 60_000;
const path = join(homedir(), ".wave-emulator.sqlite");
const session = () =>
  process.env.T3CODE_THREAD_ID || process.env.CODEX_THREAD_ID || process.env.WAVE_SESSION;

type Turn = { owner: string; mode: string; expires: number; serial: string | null };

// A turn spans separate tool calls. Only the head can open, install, or close.
// BEGIN IMMEDIATE makes enqueue and the decision to grant a turn indivisible.
export function queue(
  command: string,
  owner = session() ?? "",
  file = path,
  now = Date.now(),
  serial?: string,
) {
  if (!owner && command !== "status") throw new Error("Set WAVE_SESSION to a unique session id");
  const db = new DatabaseSync(file);
  try {
    db.exec(`PRAGMA busy_timeout=5000;
      BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS turns (
        id INTEGER PRIMARY KEY, owner TEXT UNIQUE, mode TEXT, expires INTEGER, serial TEXT
      )`);
    db.prepare("DELETE FROM turns WHERE expires <= ?").run(now);
    const list = () => db.prepare("SELECT * FROM turns ORDER BY id").all() as unknown as Turn[];
    const turns = list();
    const [head, next] = turns;
    let result: string;
    if (command === "status") result = JSON.stringify(list());
    else if (command === "take" || command === "scratch") {
      const mode = command === "take" ? "shared" : "scratch";
      const mine = !head || head.owner === owner;
      if (turns.some((t) => t.owner === owner && t.mode !== mode))
        throw new Error("Release your existing turn before switching modes");
      db.prepare(
        `INSERT INTO turns(owner,mode,expires) VALUES(?,?,?)
        ON CONFLICT(owner) DO UPDATE SET expires=excluded.expires`,
      ).run(owner, mode, now + (mine ? lease : 30_000));
      result = mine ? "ready wave-marquee " + mode : "waiting";
    } else {
      if (!head || head.owner !== owner)
        throw new Error(
          "No active turn. Run node scripts/perf/emulatorQueue.ts take or scratch first",
        );
      if (command === "release") {
        db.prepare("DELETE FROM turns WHERE owner=?").run(owner);
        result = "released";
      } else {
        db.prepare("UPDATE turns SET expires=? WHERE owner=?").run(now + lease, owner);
        if (command === "finish")
          result = head.mode === "shared" && next?.mode === "shared" ? "handoff" : "shutdown";
        else if (command === "renew") result = head.mode;
        else if (command === "boot" && head.mode === "scratch" && !head.serial && serial) {
          db.prepare("UPDATE turns SET serial=? WHERE owner=?").run(serial, owner);
          result = serial;
        } else if (
          command === "check" &&
          head.mode === "scratch" &&
          serial &&
          head.serial === serial
        )
          result = serial;
        else
          throw new Error(
            "Expected the disposable emulator started by emulator.ts during this scratch turn",
          );
      }
    }
    db.exec("COMMIT");
    return result;
  } finally {
    db.close();
  }
}

export function requireEmulatorTurn(serial: string, disposable = false) {
  const mode = queue("renew");
  if (disposable || mode === "scratch") {
    const port = /^emulator-(\d+)$/.exec(serial)?.[1];
    const pid = port && emulatorPid(Number(port));
    if (!pid) throw new Error("Cannot verify disposable emulator process");
    queue("check", session(), path, Date.now(), serial + "/" + pid);
  }
  // Large seeds and A/B runs can outlive an interactive turn.
  setInterval(() => queue("renew"), 5 * 60_000).unref();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const command = process.argv[2] ?? "status";
  if (!["take", "scratch", "status", "renew", "finish", "release"].includes(command))
    throw new Error("Use take, scratch, status, renew, finish or release");
  let result = queue(command);
  if (result === "waiting") console.log("Waiting for wave-marquee");
  while (result === "waiting") {
    await sleep(1000);
    result = queue(command);
  }
  console.log(result);
}
