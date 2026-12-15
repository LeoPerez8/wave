/** Collect public GitHub review, merge, job and release timestamps into the private local journal. */
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recordDeliveryEvent, deliveryStorePath } from "./delivery-store.ts";
import type { DeliveryEvent } from "./delivery-report.ts";

function gh<T>(args: string[]): T {
  return JSON.parse(
    execFileSync("gh", ["api", ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
      windowsHide: true,
    }),
  ) as T;
}

interface Review {
  state: string;
  submitted_at: string | null;
  id: number;
}
interface Pull {
  merged_at: string | null;
  merge_commit_sha: string | null;
  base: { sha: string };
}
interface Run {
  id: number;
  name: string;
  run_attempt: number;
  created_at: string;
  run_started_at: string | null;
  updated_at: string;
  head_sha: string;
  conclusion: string | null;
}
interface Runs {
  workflow_runs: Run[];
}
interface Job {
  id: number;
  name: string;
  started_at: string | null;
  completed_at: string | null;
  conclusion: string | null;
}
interface Jobs {
  jobs: Job[];
}
interface Release {
  published_at: string | null;
  target_commitish: string;
  assets: Array<{
    id: number;
    name: string;
    created_at: string;
    updated_at: string;
    digest?: string | null;
  }>;
}
interface SealedProvenance {
  source?: string;
  artifact?: { signedSha256?: string };
}

async function put(
  scope: string,
  kind: DeliveryEvent["kind"],
  at: string | null,
  source: string,
  extra: Partial<DeliveryEvent> = {},
): Promise<void> {
  if (!at || !Number.isFinite(Date.parse(at))) return;
  await recordDeliveryEvent(deliveryStorePath(), { scope, kind, at, source, ...extra });
}

/** `gh` supplies only public workflow metadata; no commit message, review body or conversation is read. */
export async function collectGitHubDelivery(
  scope: string,
  prNumber: number,
  commit: string,
  tag: string,
): Promise<void> {
  const repo = process.env.GITHUB_REPOSITORY;
  if (!repo || !scope || !Number.isInteger(prNumber) || !commit || !tag)
    throw new Error("GITHUB_REPOSITORY and scope, PR number, commit, and release tag are required");

  const pull = gh<Pull>([`repos/${repo}/pulls/${prNumber}`]);
  const reviews = gh<Review[]>([`repos/${repo}/pulls/${prNumber}/reviews?per_page=100`]);
  for (const review of reviews)
    if (review.state === "APPROVED")
      await put(scope, "reviewed", review.submitted_at, "GitHub pull request review", {
        identity: String(review.id),
        commit,
        candidate: commit,
        base: pull.base.sha,
        workflow: "pull-request-review",
      });
  await put(scope, "merged", pull.merged_at, "GitHub pull request merge", {
    identity: String(prNumber),
    commit: pull.merge_commit_sha ?? commit,
    candidate: commit,
    base: pull.base.sha,
    workflow: "pull-request-merge",
    ...(pull.merge_commit_sha ? { mergeCommit: pull.merge_commit_sha } : {}),
    ...(pull.merged_at ? { outcome: "success" } : {}),
  });

  const runs = gh<Runs>([
    `repos/${repo}/actions/runs?head_sha=${encodeURIComponent(commit)}&per_page=100`,
  ]);
  for (const run of runs.workflow_runs) {
    const runIdentity = `${run.id}/${run.run_attempt}`;
    await put(scope, "queued", run.created_at, "GitHub Actions workflow", {
      identity: runIdentity,
      attempt: run.run_attempt,
      commit,
      candidate: commit,
      base: pull.base.sha,
      workflow: run.name,
    });
    await put(scope, "started", run.run_started_at, "GitHub Actions workflow", {
      identity: runIdentity,
      attempt: run.run_attempt,
      commit,
      candidate: commit,
      base: pull.base.sha,
      workflow: run.name,
    });
    await put(scope, "workflow-ended", run.updated_at, "GitHub Actions workflow", {
      identity: runIdentity,
      attempt: run.run_attempt,
      commit,
      candidate: commit,
      base: pull.base.sha,
      workflow: run.name,
      outcome:
        run.conclusion === "success"
          ? "success"
          : run.conclusion === "cancelled"
            ? "cancelled"
            : "failure",
    });
    const jobs = gh<Jobs>([`repos/${repo}/actions/runs/${run.id}/jobs?per_page=100`]);
    for (const job of jobs.jobs) {
      const identity = `${run.id}/${run.run_attempt}/${job.id}/${job.name}`;
      await put(scope, "started", job.started_at, "GitHub Actions job", {
        identity,
        attempt: run.run_attempt,
        commit,
        candidate: commit,
        base: pull.base.sha,
        workflow: run.name,
      });
      await put(scope, "completed", job.completed_at, "GitHub Actions job", {
        identity,
        attempt: run.run_attempt,
        commit,
        candidate: commit,
        base: pull.base.sha,
        workflow: run.name,
        outcome:
          job.conclusion === "success"
            ? "success"
            : job.conclusion === "cancelled"
              ? "cancelled"
              : "failure",
      });
    }
  }

  const release = gh<Release>([`repos/${repo}/releases/tags/${encodeURIComponent(tag)}`]);
  const version = tag.replace(/^v/, "");
  const apk = release.assets.find((asset) => asset.name === `wave-${version}.apk`);
  const recordName = `wave-${version}.provenance.json`;
  const provenanceAsset = release.assets.find((asset) => asset.name === recordName);
  let signed = false;
  if (apk && provenanceAsset) {
    const dir = await mkdtemp(join(tmpdir(), "wave-delivery-provenance-"));
    try {
      execFileSync("gh", ["release", "download", tag, "--pattern", recordName, "--dir", dir], {
        stdio: "ignore",
        windowsHide: true,
      });
      const record = JSON.parse(await readFile(join(dir, recordName), "utf8")) as SealedProvenance;
      const expected = record.artifact?.signedSha256;
      const actual = apk.digest?.replace(/^sha256:/, "");
      signed = Boolean(
        record.source === commit &&
        expected &&
        /^[a-f0-9]{64}$/i.test(expected) &&
        actual?.toLowerCase() === expected.toLowerCase(),
      );
    } catch {
      signed = false;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  const identity = tag;
  if (release.published_at)
    await put(scope, "release-public", release.published_at, "GitHub Release API", {
      identity,
      outcome: "success",
      commit,
      candidate: commit,
      base: pull.base.sha,
      workflow: `release:${tag}`,
      mergeCommit: pull.merge_commit_sha ?? commit,
    });
  if (apk)
    await put(scope, "apk-uploaded", apk.created_at, "GitHub Release asset API", {
      identity,
      outcome: signed ? "success" : "unknown",
      signed,
      commit,
      candidate: commit,
      base: pull.base.sha,
      workflow: `release:${tag}`,
      mergeCommit: pull.merge_commit_sha ?? commit,
    });
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("/scripts/ci/delivery-github.ts")) {
  const [scope, pr, commit, tag] = process.argv.slice(2);
  if (!scope || !pr || !commit || !tag)
    throw new Error("Usage: delivery-github.ts <scope> <pr-number> <merge-commit> <release-tag>");
  collectGitHubDelivery(scope, Number(pr), commit, tag).catch((error: unknown) => {
    process.stderr.write(`${String(error)}\n`);
    process.exitCode = 1;
  });
}
