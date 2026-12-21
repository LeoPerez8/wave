import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { admitBundle, digestOf } from "./release-gate.ts";

const { GITHUB_OUTPUT, RUNNER_TEMP, EVIDENCE, RELEASE_TAG } = process.env;
if (!GITHUB_OUTPUT || !RUNNER_TEMP || !EVIDENCE || !RELEASE_TAG)
  throw new Error("Missing evidence");
const candidate = JSON.parse(readFileSync(join(RUNNER_TEMP, "candidate.json"), "utf8"));
const digest = digestOf(join(RUNNER_TEMP, "update"));
const { source, releaseTag, runtimeVersion } = admitBundle(JSON.parse(EVIDENCE), candidate, digest);
const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8", windowsHide: true }).trim();
if (
  releaseTag !== RELEASE_TAG ||
  git("rev-parse", "HEAD") !== source ||
  !git("ls-remote", "origin", "refs/tags/" + releaseTag, "refs/tags/" + releaseTag + "^{}")
    .split("\n")
    .at(-1)
    ?.startsWith(source + "\t")
)
  throw new Error("Release tag or checkout does not match the admitted source");
appendFileSync(GITHUB_OUTPUT, "runtime=" + runtimeVersion + "\ndigest=" + digest + "\n");
