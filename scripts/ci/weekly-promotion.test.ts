import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type DatedRelease, weeklyCandidates } from "./weekly-promotion.ts";

/** Tuesday 2026-12-29, 10:00 in São Paulo. */
const TUESDAY = "2026-12-29T13:00:00Z";

/** A phone release, published at one time, with its files uploaded then or later. */
const phone = (tagName: string, publishedAt: string, uploadedAt = publishedAt): DatedRelease => ({
  tagName,
  publishedAt,
  assets: ["apk", "provenance.json"].map((file) => ({
    name: `wave-${tagName.slice(1)}.${file}`,
    createdAt: uploadedAt,
  })),
});

const pick = (input: Partial<Parameters<typeof weeklyCandidates>[0]>) => {
  const releases = input.releases ?? [];
  return weeklyCandidates({
    now: new Date(TUESDAY),
    skip: "",
    tags: releases.map((release) => release.tagName),
    ...input,
    releases,
  });
};

describe("the weekly promotion's version", () => {
  it("is the newest phone release that has been out for 48 hours, by version", () => {
    const { tags } = pick({
      releases: [
        phone("v2.9.0-ti", "2026-12-20T13:00:00Z"),
        phone("v2.10.0-ti", "2026-12-27T13:00:00Z"),
        phone("v2.11.0-ti", "2026-12-27T13:00:01Z"),
      ],
    });
    assert.deepEqual(tags, ["v2.10.0-ti", "v2.9.0-ti"]);
  });

  it("counts the 48 hours from the phone's files when the desktop published the release first", () => {
    const { tags } = pick({
      releases: [phone("v2.10.0-ti", "2026-12-20T13:00:00Z", "2026-12-28T13:00:00Z")],
    });
    assert.deepEqual(tags, []);
  });

  it("is never a version with no phone release", () => {
    const desktop = {
      tagName: "v2.10.0-ti",
      publishedAt: "2026-12-20T13:00:00Z",
      assets: [{ name: "wave-2.10.0-ti-win-x64.exe", createdAt: "2026-12-20T13:00:00Z" }],
    };
    const { tags } = pick({ releases: [desktop], tags: ["v2.10.0-ti", "v2.11.0-ti"] });
    assert.deepEqual(tags, []);
  });

  it("is nothing, with the reason, when none is above the newest stable version", () => {
    const { tags, reason } = pick({
      releases: [phone("v2.10.0-ti", "2026-12-20T13:00:00Z")],
      // Tagged, though its publishing failed.
      tags: ["v2.10.0-ti", "v2.10.0", "v2.9.0"],
    });
    assert.deepEqual(tags, []);
    assert.match(reason ?? "", /v2\.10\.0/);
  });
});

describe("the skipped Tuesday", () => {
  const releases = [phone("v2.10.0-ti", "2026-12-20T13:00:00Z")];
  const picked = (now: string, skip: string) =>
    pick({ releases, now: new Date(now), skip }).tags.length > 0;

  it("holds only its own date", () => {
    assert.equal(picked(TUESDAY, "2026-12-29"), false);
    assert.equal(picked("2027-01-05T13:00:00Z", "2026-12-29"), true);
    assert.equal(picked(TUESDAY, "2027-01-05"), true);
  });

  it("still holds when GitHub starts the run late, past midnight in São Paulo", () => {
    // 23:30 on Tuesday there, already Wednesday in UTC; then 01:00 on Wednesday there.
    assert.equal(picked("2026-12-30T02:30:00Z", "2026-12-29"), false);
    assert.equal(picked("2026-12-30T04:00:00Z", "2026-12-29"), false);
  });

  it("fails on a value that names no Tuesday, rather than promote what was meant to wait", () => {
    for (const skip of ["29/12/2026", "2026-12-30", "2026-02-31", "yes"])
      assert.throws(() => picked(TUESDAY, skip), /SKIP_PROMOTION_ON/, skip);
  });
});
