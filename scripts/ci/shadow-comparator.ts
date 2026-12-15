import { readFileSync } from "node:fs";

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
};

const requiredJobs = ["source", "linux", "windows"];

export const compareShadowEvidence = (evidence: ShadowEvidence): string[] => {
  const disagreements: string[] = [];
  if (!/^[a-f\d]{40}$/i.test(evidence.candidateSha)) disagreements.push("invalid candidate SHA");
  if (evidence.observedHead !== evidence.candidateSha) disagreements.push("candidate head changed");
  if (evidence.observedMainSha !== evidence.expectedMainSha)
    disagreements.push("main base changed");
  if (
    evidence.windowsObservedHead !== undefined &&
    evidence.windowsObservedHead !== evidence.candidateSha
  )
    disagreements.push("Windows candidate head changed");
  if (
    evidence.windowsObservedMainSha !== undefined &&
    evidence.windowsObservedMainSha !== evidence.expectedMainSha
  )
    disagreements.push("Windows main base changed");
  if (evidence.cancelled || evidence.conclusion === "cancelled")
    disagreements.push("cancelled run");
  if (evidence.conclusion !== "success")
    disagreements.push(`workflow conclusion: ${evidence.conclusion || "missing"}`);
  for (const job of requiredJobs) {
    const result = evidence.jobs?.[job];
    if (!result) disagreements.push(`missing ${job} evidence`);
    else if (result !== "success") disagreements.push(`${job} result: ${result}`);
  }
  return [...new Set(disagreements)];
};

if (process.argv[1]?.endsWith("shadow-comparator.ts")) {
  try {
    const path = process.argv[2];
    if (!path) throw new Error("usage: shadow-comparator.ts <evidence.json>");
    const evidence = JSON.parse(readFileSync(path, "utf8")) as ShadowEvidence;
    const disagreements = compareShadowEvidence(evidence);
    console.log(JSON.stringify({ accepted: disagreements.length === 0, disagreements }));
    if (disagreements.length) process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 2;
  }
}
