/** Collect public GitHub review, merge, job and release timestamps into the private local journal. */
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recordDeliveryEvent, deliveryStorePath } from "./delivery-store.ts";
import { activeDeliveryScope, activeDeliveryTickets } from "./delivery-event.ts";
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

export function flattenGitHubPages<T>(pages: readonly unknown[], key?: string): T[] {
  return pages.flatMap((page) => {
    const value = key ? (page as Record<string, unknown>)[key] : page;
    if (!Array.isArray(value)) throw new Error("Unexpected paginated GitHub response");
    return value as T[];
  });
}

function ghAll<T>(endpoint: string, key?: string): T[] {
  const pages = JSON.parse(
    execFileSync("gh", ["api", "--paginate", "--slurp", endpoint], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
      windowsHide: true,
    }),
  ) as unknown[];
  try {
    return flattenGitHubPages<T>(pages, key);
  } catch (error) {
    throw new Error(`Unexpected paginated GitHub response for ${endpoint}`, { cause: error });
  }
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
  head: { ref: string };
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
    size: number;
    created_at: string;
    updated_at: string;
    digest?: string | null;
  }>;
}
interface SealedProvenance {
  schema?: string;
  source?: string;
  releaseTag?: string;
  run?: { repository?: string; event?: string; ref?: string };
  artifact?: { signedSha256?: string; build?: string; updateChannel?: string };
}

const RELEASE_CERT_SHA256 = "80cee0c33afc558f4b130433c78035bba0f966f1c8f0fce422f587e245fcde65";

export function validatePublicApkEvidence(input: {
  provenance: SealedProvenance;
  repository: string;
  commit: string;
  tag: string;
  actualSha256: string;
  publicDigest: string | null | undefined;
  actualSize: number;
  publicSize: number;
  signerOutput: string;
}): boolean {
  const record = input.provenance;
  const digest = record.artifact?.signedSha256?.toLowerCase();
  const signer = /V3\.0 Signer: certificate SHA-256 digest: ([a-f0-9]{64})/i.exec(
    input.signerOutput,
  )?.[1];
  return (
    record.schema === "wave-release-provenance/1" &&
    record.releaseTag === input.tag &&
    record.source === input.commit &&
    record.run?.repository === input.repository &&
    record.run.event === "push" &&
    record.run.ref === "refs/heads/main" &&
    record.artifact?.build === "full" &&
    record.artifact.updateChannel === "ti" &&
    /^[a-f0-9]{40}$/i.test(input.commit) &&
    /^[a-f0-9]{64}$/i.test(digest ?? "") &&
    digest === input.actualSha256.toLowerCase() &&
    digest === input.publicDigest?.replace(/^sha256:/, "").toLowerCase() &&
    input.actualSize > 0 &&
    input.actualSize === input.publicSize &&
    /Verified using v3 scheme \(APK Signature Scheme v3\): true/.test(input.signerOutput) &&
    /Number of signers: 1/.test(input.signerOutput) &&
    signer?.toLowerCase() === RELEASE_CERT_SHA256
  );
}

export function isVerifiedClosingPull(input: {
  ticketNumber: number;
  mergedAt: string | null;
  mergeCommit: string | null;
  closingIssueNumbers: readonly number[];
  ancestorStatus: "ahead" | "behind" | "identical" | "diverged";
}): boolean {
  return Boolean(
    input.mergedAt &&
    Number.isFinite(Date.parse(input.mergedAt)) &&
    input.mergeCommit &&
    /^[a-f0-9]{40}$/i.test(input.mergeCommit) &&
    input.closingIssueNumbers.includes(input.ticketNumber) &&
    (input.ancestorStatus === "ahead" || input.ancestorStatus === "identical"),
  );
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
  if (!repo || !scope || !Number.isInteger(prNumber) || !/^[a-f0-9]{40}$/i.test(commit) || !tag)
    throw new Error("GITHUB_REPOSITORY and scope, PR number, commit, and release tag are required");
  if (!/^v\d+\.\d+\.\d+-ti$/.test(tag))
    throw new Error("Field delivery collection accepts only a full ti release tag");
  if ((await activeDeliveryScope()) !== scope)
    throw new Error("GitHub collection scope must match the approved active intake");

  const pull = gh<Pull>([`repos/${repo}/pulls/${prNumber}`]);
  const branchTicket = /^(?:feat|fix)\/(\d+)-/.exec(pull.head.ref)?.[1];
  if (!branchTicket) throw new Error("GitHub pull request must use a ticket branch");
  if (!pull.merge_commit_sha || !/^[a-f0-9]{40}$/i.test(pull.merge_commit_sha))
    throw new Error("The pull request must have a full merged commit SHA");
  const sourceComparison = gh<{ status: string }>([
    `repos/${repo}/compare/${pull.merge_commit_sha}...${commit}`,
  ]);
  if (sourceComparison.status !== "ahead" && sourceComparison.status !== "identical")
    throw new Error("The release source commit must include the merged pull request");
  const reviews = ghAll<Review>(`repos/${repo}/pulls/${prNumber}/reviews?per_page=100`);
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

  // The build that counts is the main push produced by the merge. The versioned
  // release source can be a later commit and identifies the signed APK instead.
  const pushCommit = pull.merge_commit_sha;
  const runs = ghAll<Run>(
    `repos/${repo}/actions/runs?head_sha=${encodeURIComponent(pushCommit)}&per_page=100`,
    "workflow_runs",
  );
  for (const run of runs) {
    const runIdentity = `${run.id}/${run.run_attempt}`;
    await put(scope, "queued", run.created_at, "GitHub Actions workflow", {
      identity: runIdentity,
      attempt: run.run_attempt,
      commit: pushCommit,
      candidate: commit,
      base: pull.base.sha,
      workflow: run.name,
    });
    await put(scope, "started", run.run_started_at, "GitHub Actions workflow", {
      identity: runIdentity,
      attempt: run.run_attempt,
      commit: pushCommit,
      candidate: commit,
      base: pull.base.sha,
      workflow: run.name,
    });
    await put(scope, "workflow-ended", run.updated_at, "GitHub Actions workflow", {
      identity: runIdentity,
      attempt: run.run_attempt,
      commit: pushCommit,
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
    for (let attempt = 1; attempt <= run.run_attempt; attempt++) {
      const jobs = ghAll<Job>(
        `repos/${repo}/actions/runs/${run.id}/attempts/${attempt}/jobs?per_page=100`,
        "jobs",
      );
      for (const job of jobs) {
        const identity = `${run.id}/${attempt}/${job.id}/${job.name}`;
        await put(scope, "started", job.started_at, "GitHub Actions job", {
          identity,
          attempt,
          commit: pushCommit,
          candidate: commit,
          base: pull.base.sha,
          workflow: run.name,
        });
        await put(scope, "completed", job.completed_at, "GitHub Actions job", {
          identity,
          attempt,
          commit: pushCommit,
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
  }

  const release = gh<Release>([`repos/${repo}/releases/tags/${encodeURIComponent(tag)}`]);
  const ref = gh<{ object: { type: string; sha: string } }>([
    `repos/${repo}/git/ref/tags/${encodeURIComponent(tag)}`,
  ]);
  let tagObject = ref.object;
  for (let depth = 0; tagObject.type === "tag" && depth < 4; depth++) {
    const annotated = gh<{ object: { type: string; sha: string } }>([
      `repos/${repo}/git/tags/${tagObject.sha}`,
    ]);
    tagObject = annotated.object;
  }
  if (tagObject.type !== "commit" || tagObject.sha !== commit)
    throw new Error("The published tag must resolve to the exact full source commit");
  const version = tag.replace(/^v/, "");
  const apk = release.assets.find((asset) => asset.name === `wave-${version}.apk`);
  const recordName = `wave-${version}.provenance.json`;
  const provenanceAsset = release.assets.find((asset) => asset.name === recordName);
  let signed = false;
  let apkSha256: string | undefined;
  let apkSize: number | undefined;
  let signerSha256: string | undefined;
  let approvedTickets: string[] | undefined;
  let publicUrl: string | undefined;
  if (apk && provenanceAsset && release.published_at) {
    const dir = await mkdtemp(join(tmpdir(), "wave-delivery-provenance-"));
    try {
      execFileSync(
        "gh",
        ["release", "download", tag, "--pattern", recordName, "--pattern", apk.name, "--dir", dir],
        {
          stdio: "ignore",
          windowsHide: true,
        },
      );
      const record = JSON.parse(await readFile(join(dir, recordName), "utf8")) as SealedProvenance;
      const apkPath = join(dir, apk.name);
      const bytes = await readFile(apkPath);
      const actualSha = createHash("sha256").update(bytes).digest("hex");
      const actualSize = (await stat(apkPath)).size;
      const signerTool = process.env.WAVE_APKSIGNER ?? "apksigner";
      const signerOutput =
        process.platform === "win32" && /\.bat$/i.test(signerTool)
          ? execFileSync(
              process.env.ComSpec ?? "cmd.exe",
              ["/d", "/c", "call", signerTool, "verify", "-v", "--print-certs", apkPath],
              {
                encoding: "utf8",
                stdio: ["ignore", "pipe", "pipe"],
                windowsHide: true,
              },
            )
          : execFileSync(signerTool, ["verify", "-v", "--print-certs", apkPath], {
              encoding: "utf8",
              stdio: ["ignore", "pipe", "pipe"],
              windowsHide: true,
            });
      signed = validatePublicApkEvidence({
        provenance: record,
        repository: repo,
        commit,
        tag,
        actualSha256: actualSha,
        publicDigest: apk.digest,
        actualSize,
        publicSize: apk.size,
        signerOutput,
      });
      if (signed) {
        apkSha256 = actualSha;
        apkSize = actualSize;
        signerSha256 = RELEASE_CERT_SHA256;
        approvedTickets = await verifiedApprovedTickets(
          repo,
          await activeDeliveryTickets(scope),
          commit,
        );
        publicUrl = `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(apk.name)}`;
      }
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
      ...(signed && apkSha256 && apkSize && signerSha256 && approvedTickets && publicUrl
        ? { apkSha256, apkSize, signerSha256, approvedTickets, publicUrl }
        : {}),
      commit,
      candidate: commit,
      base: pull.base.sha,
      workflow: `release:${tag}`,
      mergeCommit: pull.merge_commit_sha ?? commit,
    });
}

/** Prove each intake ticket is closed by a merged public PR in this release source. */
async function verifiedApprovedTickets(
  repo: string,
  tickets: string[],
  source: string,
): Promise<string[]> {
  const verified: string[] = [];
  for (const ticket of tickets) {
    const number = ticket.replace(/^#/, "");
    if (!/^\d+$/.test(number)) throw new Error(`Invalid approved ticket ${ticket}`);
    const issue = gh<{ state: string }>([`repos/${repo}/issues/${number}`]);
    if (issue.state !== "closed") throw new Error(`Approved ticket ${ticket} is not closed`);
    const refs = ghAll<{
      event: string;
      source?: { issue?: { number?: number; pull_request?: unknown } };
    }>(`repos/${repo}/issues/${number}/timeline?per_page=100`);
    let included = false;
    for (const ref of refs.filter(
      (event) => event.event === "cross-referenced" && event.source?.issue?.pull_request,
    )) {
      const prNumber = ref.source?.issue?.number;
      if (!prNumber) continue;
      const owner = repo.split("/")[0];
      const name = repo.split("/")[1];
      const result = gh<{
        data?: {
          repository?: {
            pullRequest?: {
              mergedAt: string | null;
              mergeCommit?: { oid?: string } | null;
              closingIssuesReferences?: { nodes?: Array<{ number: number }> };
            } | null;
          };
        };
      }>([
        "graphql",
        "-f",
        "query=query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){pullRequest(number:$number){mergedAt mergeCommit{oid} closingIssuesReferences(first:100){nodes{number}}}}}",
        "-F",
        `owner=${owner}`,
        "-F",
        `name=${name}`,
        "-F",
        `number=${prNumber}`,
      ]);
      const pr = result.data?.repository?.pullRequest;
      const merge = pr?.mergeCommit?.oid;
      if (!pr || !merge) continue;
      const comparison = gh<{ status: string }>([`repos/${repo}/compare/${merge}...${source}`]);
      if (
        isVerifiedClosingPull({
          ticketNumber: Number(number),
          mergedAt: pr.mergedAt,
          mergeCommit: merge,
          closingIssueNumbers:
            pr.closingIssuesReferences?.nodes?.map((issue) => issue.number) ?? [],
          ancestorStatus: comparison.status as "ahead" | "behind" | "identical" | "diverged",
        })
      ) {
        included = true;
        break;
      }
    }
    if (!included)
      throw new Error(
        `Approved ticket ${ticket} has no verified closing commit in release source ${source}`,
      );
    verified.push(`#${number}`);
  }
  return verified;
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
