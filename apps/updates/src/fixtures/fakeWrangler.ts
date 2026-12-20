// Preloaded only in the publishing test's child process. Intercept the invocation
// before shell resolution so these tests never run an installed npx.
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
    assert.equal(command, "npx");
    assert.deepEqual(args.slice(0, 4), ["--yes", "wrangler@4", "r2", "object"]);
    const [, , , , operation, key, , file] = args;
    assert.ok(key);
    const env = options.env ?? process.env;
    const signing = env["UPDATES_SIGNING_KEY"] ? "present" : "none";
    appendFileSync(join(root, "calls.log"), `${operation} ${key} key=${signing}\n`);
    const object = join(root, "r2", key);
    if (operation === "delete") return rmSync(object, { force: true });
    assert.equal(args[6], "--file");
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
