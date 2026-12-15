import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { APP_PACKAGE, type AppPackage, versionOnly } from "./changes.ts";

const root = process.cwd();

// Desktop reads the phone icon and PO token page. Only source, tests and the
// Android module build script are private, not the entire mobile workspace.
const phoneModule =
  /^apps\/mobile\/modules\/[^/]+\/android\/(?:src\/main\/java\/.+\.kt|src\/test\/.+|build\.gradle)$/;

export const unchangedInputs = (
  group: "desktop" | "phone",
  paths: readonly string[],
  manifest?: AppPackage,
): boolean =>
  paths.every((path) => {
    if (group === "phone") return /^apps\/desktop\/(src|native|e2e)\//.test(path);
    if (path === APP_PACKAGE) return manifest !== undefined && versionOnly(manifest);
    return path.startsWith("apps/mobile/src/") || phoneModule.test(path);
  });

const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8", windowsHide: true });

const stagedTree = (): string => {
  const currentIndex = resolve(
    root,
    process.env.GIT_INDEX_FILE ?? git("rev-parse", "--git-path", "index").trim(),
  );
  if (!existsSync(currentIndex)) throw new Error("gate index is missing");
  const temp = mkdtempSync(join(tmpdir(), "wave-gate-index-"));
  const isolatedIndex = join(temp, "index");
  try {
    copyFileSync(currentIndex, isolatedIndex);
    return execFileSync("git", ["write-tree"], {
      cwd: root,
      encoding: "utf8",
      windowsHide: true,
      env: { ...process.env, GIT_INDEX_FILE: isolatedIndex },
    }).trim();
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
};

const testShardCommand = (shard: string, margin: number) =>
  `node scripts/ci/run-tests.ts --shard ${shard} --time-margin ${margin} --retry-slow-files`;

interface TestShardProof {
  readonly version: 1;
  readonly key: string;
  readonly checkedAt: number;
  readonly expiresAt: number;
}

const proofLifetimeMs = 120 * 60_000;

interface ProofContext {
  readonly tree: string;
  readonly base: string;
  readonly os: "linux" | "windows";
  readonly node: string;
  readonly pnpm: string;
  readonly toolchain: Readonly<Record<string, string>>;
}

const commandVersion = (command: string, args: readonly string[]): string => {
  const result = spawnSync(command, args, { encoding: "utf8", windowsHide: true });
  if (result.error || result.status !== 0) throw new Error("Cannot identify " + command);
  return result.stdout.trim() + result.stderr.trim();
};

const proofContext = (unit: string): ProofContext => {
  // Binding the complete staged tree and base is deliberately conservative. It covers source,
  // workflows, tool pins, test selection, configuration and command dependencies together.
  const tree = stagedTree();
  const [base] = git("rev-parse", "origin/main^{commit}").trim().split(/\r?\n/);
  const os = process.env.CHECK_OS;
  if (os !== "linux" && os !== "windows") throw new Error("unknown check platform");
  const pnpm = git("show", ":package.json").match(/"packageManager"\s*:\s*"([^"]+)"/)?.[1];
  if (!tree || !base || !pnpm) throw new Error("gate proof inputs are incomplete");
  const toolchain: Record<string, string> = { nodeOptions: process.env.NODE_OPTIONS ?? "" };
  if (unit === "tests") {
    toolchain.bash = commandVersion("bash", ["--version"]);
    toolchain.git = commandVersion("git", ["--version"]);
    toolchain.python = commandVersion("python3", ["--version"]);
  }
  if (unit === "secret-scan") {
    toolchain.head = git("rev-parse", "HEAD").trim();
    toolchain.bash = commandVersion("bash", ["--version"]);
    toolchain.git = commandVersion("git", ["--version"]);
  }
  const needsRust =
    ["desktop-checks", "desktop-build"].includes(unit) || unit.startsWith("group:desktop:");
  const needsJava =
    ["native-tests", "desktop-build"].includes(unit) || unit.startsWith("group:desktop:");
  if (needsRust) {
    toolchain.rustc = commandVersion("rustc", ["--version"]);
    toolchain.cargo = commandVersion("cargo", ["--version"]);
  }
  if (needsJava) {
    const java = process.env.JAVA_HOME
      ? join(process.env.JAVA_HOME, "bin", process.platform === "win32" ? "java.exe" : "java")
      : "java";
    toolchain.java = commandVersion(java, ["-version"]);
  }
  if (unit === "native-tests") {
    const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
    if (!sdk) throw new Error("Android SDK location is unknown");
    for (const area of ["platforms", "build-tools", "ndk"]) {
      const root = join(sdk, area);
      const versions = existsSync(root) ? readdirSync(root).toSorted() : [];
      toolchain[`android-${area}`] = versions
        .map((version) => {
          const properties = join(root, version, "source.properties");
          return `${version}:${existsSync(properties) ? readFileSync(properties, "utf8") : "missing"}`;
        })
        .join("\n");
    }
  }
  if (unit === "canvas")
    toolchain.playwright = commandVersion("pnpm", [
      "--filter",
      "@wave/mobile",
      "exec",
      "playwright",
      "--version",
    ]);
  return { tree, base, os, node: process.version, pnpm, toolchain };
};

const shardProofKey = (shard: string, margin: number, context = proofContext("tests")): string => {
  return createHash("sha256")
    .update(JSON.stringify({ ...context, shard, margin, command: testShardCommand(shard, margin) }))
    .digest("hex");
};

const outputFingerprint = (paths: readonly string[]): string => {
  const entries: Array<{ readonly path: string; readonly value: string }> = [];
  const visit = (path: string, relative: string) => {
    const info = lstatSync(path);
    if (info.isSymbolicLink()) {
      entries.push({ path: relative, value: `link:${readlinkSync(path)}` });
    } else if (info.isDirectory()) {
      entries.push({ path: relative, value: "directory" });
      for (const child of readdirSync(path).toSorted())
        visit(`${path}/${child}`, `${relative}/${child}`);
    } else if (info.isFile()) {
      entries.push({
        path: relative,
        value: createHash("sha256").update(readFileSync(path)).digest("hex"),
      });
    } else {
      throw new Error(`unsupported gate output: ${path}`);
    }
  };
  for (const path of paths.toSorted()) visit(path, path);
  return createHash("sha256").update(JSON.stringify(entries)).digest("hex");
};

const unitProofKey = (
  unit: string,
  context = proofContext(unit),
  outputs: readonly string[] = [],
): string => {
  return createHash("sha256")
    .update(
      JSON.stringify({
        ...context,
        unit,
        command: `scripts/ci/check.sh ${unit} --full`,
        outputs: outputFingerprint(outputs),
      }),
    )
    .digest("hex");
};

const readProof = (path: string, key: () => string): number | undefined => {
  const now = Date.now();
  try {
    const proof = JSON.parse(readFileSync(path, "utf8")) as TestShardProof;
    if (
      proof.version === 1 &&
      proof.key === key() &&
      Number.isSafeInteger(proof.checkedAt) &&
      Number.isSafeInteger(proof.expiresAt) &&
      proof.checkedAt <= now &&
      proof.expiresAt === proof.checkedAt + proofLifetimeMs &&
      proof.expiresAt > now
    )
      return proof.checkedAt;
  } catch {
    // Missing or corrupt evidence is a cache miss. The job will run again.
  }
  return undefined;
};

const writeProof = (path: string, key: string): void => {
  const now = Date.now();
  const proof: TestShardProof = {
    version: 1,
    key,
    checkedAt: now,
    expiresAt: now + proofLifetimeMs,
  };
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(proof)}\n`, { flag: "wx" });
  try {
    for (;;) {
      try {
        // Linking publishes the complete file atomically and doesn't replace an existing proof
        // on Windows. Concurrent writers accept the winner when its proof is still valid.
        linkSync(temporary, path);
        return;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        if (readProof(path, () => key) !== undefined) return;
        try {
          unlinkSync(path);
        } catch (unlinkError) {
          if ((unlinkError as NodeJS.ErrnoException).code !== "ENOENT") throw unlinkError;
        }
      }
    }
  } finally {
    try {
      unlinkSync(temporary);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [group, before, after] = process.argv.slice(2);
  if (group === "test-shards") {
    const [action, directory, countText, marginText] = process.argv.slice(3);
    const count = Number(countText);
    const margin = Number(marginText);
    if (
      !action ||
      !directory ||
      !Number.isInteger(count) ||
      count < 1 ||
      !Number.isInteger(margin) ||
      margin < 1
    )
      process.exit(1);
    if (action === "read-all") {
      const context = proofContext("tests");
      for (let n = 1; n <= count; n++) {
        const path = `${directory}/${process.env.CHECK_OS}-tests-${n}-of-${count}.json`;
        const checkedAt = readProof(path, () => shardProofKey(`${n}/${count}`, margin, context));
        if (checkedAt !== undefined) console.log(`${n} ${new Date(checkedAt).toISOString()}`);
      }
      process.exit(0);
    }
    process.exit(1);
  }
  if (group === "unit" || group === "test-shard") {
    const [action, path, unit, ...args] = process.argv.slice(3);
    if (!action || !path || !unit) process.exit(1);
    const margin = Number(args[0]);
    if (group === "test-shard" && (!Number.isInteger(margin) || margin < 1)) process.exit(1);
    const key = () =>
      group === "unit" ? unitProofKey(unit, undefined, args) : shardProofKey(unit, margin);
    if (action === "read") {
      const checkedAt = readProof(path, key);
      if (checkedAt !== undefined) console.log("reused " + new Date(checkedAt).toISOString());
    } else if (action === "write") writeProof(path, key());
    else process.exit(1);
    process.exit(0);
  }
  if ((group !== "desktop" && group !== "phone") || !before || !after) process.exit(1);
  // Include both sides of a rename. A missing object, oversized diff or any other
  // Git error exits unsuccessfully and the gate runs the group.
  const paths = git(
    "diff",
    "--no-ext-diff",
    "--ignore-submodules=none",
    "--no-renames",
    "--name-only",
    "-z",
    before,
    after,
    "--",
  )
    .split("\0")
    .filter(Boolean);
  const manifest =
    group === "desktop" && paths.includes(APP_PACKAGE)
      ? {
          previous: git("show", `${before}:${APP_PACKAGE}`),
          current: git("show", `${after}:${APP_PACKAGE}`),
        }
      : undefined;
  if (unchangedInputs(group, paths, manifest)) console.log("unchanged");
}
