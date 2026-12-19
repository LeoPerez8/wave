import assert from "node:assert/strict";
import { it } from "node:test";
import { tiPublication } from "./tiPublication.ts";
import { latestApkKey, latestKey, historyKey } from "./layout.ts";

const setup = () => {
  const key = latestKey("ti", "a");
  const files = new Map([
    [key, "previous"],
    [historyKey("ti"), "[]"],
  ]);
  const bucket = {
    read: async (k: string) => files.get(k) ?? null,
    put: async (k: string, data: Uint8Array) => {
      files.set(k, new TextDecoder().decode(data));
    },
    remove: async (k: string) => {
      files.delete(k);
    },
  };
  const act = (run: number, action: "start" | "abort" | "rollback" | "finish") =>
    tiPublication(bucket, run, action, "a", "digest");
  return { files, key, act, bucket };
};

it("a failed APK restores the previous update and history", async () => {
  const { files, key, act } = setup();
  await act(10, "start");
  files.set(key, "early");
  files.set(historyKey("ti"), "[1]");
  await act(10, "abort");
  assert.equal(files.get(key), "previous");
  assert.equal(files.get(historyKey("ti")), "[]");
});
it("late APK and failure handlers cannot overwrite rollback or a newer run", async () => {
  for (const action of ["rollback", "start"] as const) {
    const { files, key, act } = setup();
    await act(10, "start");
    files.set(key, "early");
    await act(11, action);
    files.set(key, "new");
    await act(10, "abort");
    await assert.rejects(act(10, "finish"));
    await assert.rejects(act(10, "start"));
    assert.equal(files.get(key), "new");
  }
});
it("finishing keeps the admitted bundle even if cleanup retries", async () => {
  const { files, key, act } = setup();
  await act(10, "start");
  files.set(key, "early");
  await act(10, "finish");
  await act(10, "abort");
  assert.equal(files.get(key), "early");
});

it("restores APK metadata when publication fails after the APK write", async () => {
  const { files, act } = setup();
  files.set(latestApkKey("ti"), "sealed");
  await act(10, "start");
  files.set(latestApkKey("ti"), "partial");
  await act(10, "abort");
  assert.equal(files.get(latestApkKey("ti")), "sealed");
});
it("only the withdrawn run can retry its matching export through full admission", async () => {
  const { act, bucket } = setup();
  const retry = () => tiPublication(bucket, 10, "check", "a", "digest");
  await act(10, "start");
  await act(10, "abort");
  assert.equal(await retry(), "fallback");
  await assert.rejects(tiPublication(bucket, 10, "check", "a", "other"));
  await act(11, "rollback");
  await assert.rejects(retry());
});
