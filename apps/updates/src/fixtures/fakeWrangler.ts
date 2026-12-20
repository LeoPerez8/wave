// Preloaded only in the publishing test's child process. No real Wrangler invocation.
import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { dirname, join } from "node:path";
import { mock } from "node:test";

const root = process.env["FAKE_BUCKET"];
assert.ok(root);

mock.method(
  childProcess,
  "execFileSync",
  (command: string, args: string[], options: { env?: NodeJS.ProcessEnv }) => {
    assert.equal(command, process.execPath);
    assert.equal(args[0], join(import.meta.dirname, "../../node_modules/wrangler/bin/wrangler.js"));
    assert.deepEqual(args.slice(1, 3), ["r2", "object"]);
    const [, , , operation, key, , file] = args;
    assert.ok(key);
    const env = options.env ?? process.env;
    assert.ok(!("WAVE_DESKTOP_UPDATE_SIGNING_KEY" in env));
    const signing = env["UPDATES_SIGNING_KEY"] ? "present" : "none";
    appendFileSync(join(root, "calls.log"), `${operation} ${key} key=${signing}\n`);
    const object = join(root, "r2", key);
    if (operation === "delete") return rmSync(object, { force: true });
    assert.equal(args[5], "--file");
    assert.ok(file);
    if (operation === "put") {
      mkdirSync(dirname(object), { recursive: true });
      return copyFileSync(file, object);
    }
    assert.equal(operation, "get");
    if (!existsSync(object)) {
      throw Object.assign(new Error("Missing object"), { stderr: "key does not exist" });
    }
    return copyFileSync(object, file);
  },
);
syncBuiltinESMExports();
