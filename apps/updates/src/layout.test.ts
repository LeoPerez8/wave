import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { WAVE_UPDATES_ORIGIN, versionOrder } from "@wave/core";
import {
  NOTES_WINDOW,
  RELEASE_LINE_MAX,
  UPDATES_ORIGIN,
  notesAnswer,
  releaseOrder,
} from "./layout.ts";

it("keeps the publish scripts' Worker origin aligned with Core", () => {
  assert.equal(UPDATES_ORIGIN, WAVE_UPDATES_ORIGIN);
});

it("counts versions as @wave/core does", () => {
  const versions = ["0.0.0", "1.2.3", "1.2.3-ti", "10.99.99-ti", "1.100.0", "1.2", "v1.2.3", ""];
  for (const version of versions)
    assert.equal(releaseOrder(version), versionOrder(version), version);
});

describe("notesAnswer", () => {
  const sections = (word: string, count: number) => ({
    new: Array.from({ length: count }, (_, index) => `${word} ${index}: um recurso novo`),
    fixes: Array.from({ length: count }, (_, index) => `${word} ${index}: uma correção`),
  });
  const release = (version: string, count: number) => ({
    version,
    date: "2026-11-01T09:30:00.000Z",
    notes: { en: sections("New", count), "pt-BR": sections("Novo", count) },
  });
  const lines = (answer: string) => answer.split("\n").slice(1, -2);

  it("puts the releases newest first, one per line, each starting with its version", () => {
    const answer = notesAnswer([release("1.9.0-ti", 1), release("1.10.0-ti", 1), release("x", 1)]);
    assert.deepEqual(
      lines(answer).map((line) => /^\{"version":"([^"]*)"/.exec(line)?.[1]),
      ["1.10.0-ti", "1.9.0-ti"],
    );
    assert.deepEqual((JSON.parse(answer) as { releases: unknown[] }).releases, [
      release("1.10.0-ti", 1),
      release("1.9.0-ti", 1),
    ]);
  });

  it("keeps a release's line within half the window, so What's New always gets it whole", () => {
    const answer = notesAnswer([release("1.0.0", 3000), release("0.9.0", 2)]);
    const [big, small] = lines(answer);
    assert.ok(new TextEncoder().encode(big).length <= RELEASE_LINE_MAX);
    assert.equal(RELEASE_LINE_MAX, NOTES_WINDOW / 2);
    const { notes } = JSON.parse(big!.replace(/,$/, "")) as ReturnType<typeof release>;
    assert.ok(notes.en.new.length > 50, `${notes.en.new.length} lines kept`);
    assert.deepEqual(notes.en.new, sections("New", notes.en.new.length).new);
    assert.deepEqual(notes["pt-BR"].fixes, sections("Novo", notes.en.new.length).fixes);
    assert.deepEqual(JSON.parse(small!), release("0.9.0", 2));
  });
});
