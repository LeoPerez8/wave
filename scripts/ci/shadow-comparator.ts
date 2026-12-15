import { readFileSync, writeFileSync } from "node:fs";

export type ShadowEvidence = {
  candidateSha: string;
  observedHead: string;
  expectedMainSha: string;
  observedMainSha: string;
  conclusion: string;
  cancelled: boolean;
  jobs: Record<string, string>;
  windowsObservedHead?: string;
  windowsObservedMainSha?: string;
  linuxMergedTree?: string;
  windowsMergedTree?: string;
  candidateRecheckedSha?: string;
  mainRecheckedSha?: string;
};

const requiredJobs = ["source", "linux", "windows"];

type LocalGate = { candidateSha: string; mainSha: string; mergedTree: string; exitCode: number };

export const compareShadowEvidence = (evidence: ShadowEvidence, local?: LocalGate): string[] => {
  const disagreements: string[] = [];
  if (!/^[a-f\d]{40}$/i.test(evidence.candidateSha)) disagreements.push("invalid candidate SHA");
  if (!/^[a-f\d]{40}$/i.test(evidence.expectedMainSha)) disagreements.push("invalid main SHA");
  if (evidence.observedHead !== evidence.candidateSha) disagreements.push("candidate head changed");
  if (evidence.observedMainSha !== evidence.expectedMainSha)
    disagreements.push("main base changed");
  if (evidence.windowsObservedHead !== evidence.candidateSha)
    disagreements.push("Windows candidate head changed");
  if (evidence.windowsObservedMainSha !== evidence.expectedMainSha)
    disagreements.push("Windows main base changed");
  if (!/^[a-f\d]{40}$/i.test(evidence.linuxMergedTree ?? ""))
    disagreements.push("invalid Linux merged tree");
  if (!/^[a-f\d]{40}$/i.test(evidence.windowsMergedTree ?? ""))
    disagreements.push("invalid Windows merged tree");
  if (evidence.linuxMergedTree !== evidence.windowsMergedTree)
    disagreements.push("merged trees differ");
  if (evidence.candidateRecheckedSha !== evidence.candidateSha)
    disagreements.push("candidate changed after platform checks");
  if (evidence.mainRecheckedSha !== evidence.expectedMainSha)
    disagreements.push("main changed after platform checks");
  if (evidence.cancelled || evidence.conclusion === "cancelled")
    disagreements.push("cancelled run");
  if (evidence.conclusion !== "success")
    disagreements.push(`workflow conclusion: ${evidence.conclusion || "missing"}`);
  for (const job of requiredJobs) {
    const result = evidence.jobs?.[job];
    if (!result) disagreements.push(`missing ${job} evidence`);
    else if (result !== "success") disagreements.push(`${job} result: ${result}`);
  }
  if (local) {
    if (local.candidateSha !== evidence.candidateSha) disagreements.push("local candidate differs");
    if (local.mainSha !== evidence.expectedMainSha) disagreements.push("local base differs");
    if (!/^[a-f\d]{40}$/i.test(local.mergedTree)) disagreements.push("invalid local merged tree");
    if (local.mergedTree !== evidence.linuxMergedTree)
      disagreements.push("local merged tree differs");
    if (local.exitCode !== 0) disagreements.push("local gate failed or incomplete");
  }
  return disagreements;
};

function record(env: NodeJS.ProcessEnv): ShadowEvidence {
  const jobs = {
    source: env.SOURCE_RESULT ?? "",
    linux: env.LINUX_RESULT ?? "",
    windows: env.WINDOWS_RESULT ?? "",
  };
  const results = Object.values(jobs);
  return {
    candidateSha: env.CANDIDATE_SHA ?? "",
    expectedMainSha: env.MAIN_SHA ?? "",
    observedHead: env.LINUX_HEAD ?? "",
    observedMainSha: env.LINUX_MAIN ?? "",
    windowsObservedHead: env.WINDOWS_HEAD ?? "",
    windowsObservedMainSha: env.WINDOWS_MAIN ?? "",
    linuxMergedTree: env.LINUX_TREE ?? "",
    windowsMergedTree: env.WINDOWS_TREE ?? "",
    candidateRecheckedSha: env.RECHECKED_CANDIDATE_SHA ?? "",
    mainRecheckedSha: env.RECHECKED_MAIN_SHA ?? "",
    jobs,
    conclusion: results.every((result) => result === "success") ? "success" : "failure",
    cancelled: results.includes("cancelled"),
  };
}
if (process.argv[1]?.endsWith("shadow-comparator.ts")) {
  try {
    const [path, localPath] = process.argv.slice(2);
    if (!path)
      throw new Error("usage: shadow-comparator.ts --record | <evidence.json> [local.json]");
    const evidence =
      path === "--record"
        ? record(process.env)
        : (JSON.parse(readFileSync(path, "utf8")) as ShadowEvidence);
    if (path === "--record")
      writeFileSync("shadow-evidence.json", JSON.stringify(evidence, null, 2) + "\n");
    const local = localPath
      ? (JSON.parse(readFileSync(localPath, "utf8")) as LocalGate)
      : undefined;
    const disagreements = compareShadowEvidence(evidence, local);
    console.log(JSON.stringify({ paired: !!local, disagreements }));
    if (disagreements.length) process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 2;
  }
}
