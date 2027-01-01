import { appendFileSync, writeFileSync } from "node:fs";
import type { StepRecord } from "./metrics.ts";
import { profileWindow, surfaceTitle } from "./device.ts";
import { repeatedTokens } from "./results.ts";

const fields = {
  flags: "Flags",
  token: "FrameTimelineVsyncId",
  intendedNs: "IntendedVsync",
  drawNs: "DrawStart",
  queuedNs: "SyncQueued",
  swapNs: "SwapBuffers",
  completedNs: "FrameCompleted",
  displayNs: "DisplayPresentTime",
  deadlineNs: "FrameDeadline",
} as const;
const names = Object.keys(fields) as (keyof typeof fields)[];

// Keep exact integer cells even where the normal reader's Number would round them.
// Reasons describe gaps in different stages, never a verdict about visibility.
const readRow = (header: string[], line: string, index: number) => {
  const cells = line.split(",");
  const reasons: string[] = [];
  const values = {} as Record<keyof typeof fields, string | null>;
  for (const key of names) {
    const value = cells[header.indexOf(fields[key])];
    const name = key === "completedNs" ? "completion" : key.replace(/Ns$/, "");
    if (!value || !/^-?\d{1,20}$/.test(value)) {
      reasons.push(`${value ? "malformed" : "missing"}-${name}`);
      values[key] = null;
    } else {
      values[key] = value;
      if (!Number.isSafeInteger(Number(value))) reasons.push(`unsafe-${name}`);
    }
  }
  const { token, intendedNs, swapNs, completedNs, displayNs } = values;
  if (token && BigInt(token) <= 0n) reasons.push("invalid-token");
  if (completedNs && BigInt(completedNs) === 0n) reasons.push("zero-completion");
  else if (
    completedNs &&
    [intendedNs, swapNs].some((start) => start && BigInt(completedNs) < BigInt(start))
  )
    reasons.push("stale-completion");
  if (displayNs && BigInt(displayNs) === 0n) reasons.push("zero-display");
  else if (displayNs && completedNs && BigInt(displayNs) < BigInt(completedNs))
    reasons.push("stale-display");
  return { ordinal: index + 1, ...values, reasons };
};

export const frameDiagnostics = (text: string) => {
  const parts = text.split("---PROFILEDATA---");
  const blocks = [];
  let remaining = 256;
  const omittedBlocks = Math.max(0, Math.floor(parts.length / 2) - 16);
  // A local ordinal preserves identity across blocks without copying a title.
  const windows = new Map<string, number>();
  for (let i = 1; i < parts.length && blocks.length < 16; i += 2) {
    const title = surfaceTitle(profileWindow(parts[i - 1]!));
    if (title && !windows.has(title)) windows.set(title, windows.size + 1);
    const window = title ? windows.get(title)! : null;
    const [columns = "", ...lines] = parts[i]!.split(/\r?\n/).filter((line) => line.trim());
    const header = columns.split(",");
    const missingColumns = Object.values(fields).filter((column) => !header.includes(column));
    const rows = lines.slice(0, remaining).map((line, index) => readRow(header, line, index));
    remaining -= rows.length;
    blocks.push({
      ordinal: blocks.length + 1,
      window,
      missingColumns,
      rows,
      omittedRows: lines.length - rows.length,
    });
  }
  const key = (token: string | null) =>
    token && BigInt(token) > 0n ? String(BigInt(token)) : undefined;
  const repeated = repeatedTokens(
    blocks.flatMap((block) => block.rows.map((row) => key(row.token))),
  );
  for (const block of blocks) {
    for (const row of block.rows) {
      if (!block.window) row.reasons.push("unknown-window");
      if (repeated.has(key(row.token) ?? "")) row.reasons.push("repeated-token");
    }
  }
  const status =
    omittedBlocks || blocks.some((block) => block.omittedRows)
      ? "overflow"
      : parts.length % 2 === 0
        ? "incomplete"
        : !blocks.some((block) => block.rows.length)
          ? "missing"
          : "captured";
  return { status, omittedBlocks, blocks };
};

// One fresh private file per diagnostic run. Reserve room for a final overflow marker.
export const frameWriter = (out: string) => {
  const path = out + ".frames.jsonl";
  writeFileSync(path, "", { flag: "wx", mode: 0o600 });
  let remaining = 8 * 1024 * 1024;
  const overflow = '{"status":"overflow","scope":"run"}\n';
  return (
    {
      scenario,
      variant,
      iteration,
      index,
    }: Pick<StepRecord, "scenario" | "variant" | "iteration" | "index">,
    dump: string,
  ) => {
    if (!remaining) return;
    const line =
      JSON.stringify({ scenario, variant, iteration, index, ...frameDiagnostics(dump) }) + "\n";
    const bytes = Buffer.byteLength(line);
    if (bytes + overflow.length > remaining) {
      appendFileSync(path, overflow);
      remaining = 0;
      return;
    }
    appendFileSync(path, line);
    remaining -= bytes;
  };
};
