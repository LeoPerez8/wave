import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { decideStyleEvidence } from "./index.ts";
import type { StyleEvidenceClaim } from "./index.ts";

const claim = (
  source: string,
  label: string,
  extra: Partial<StyleEvidenceClaim> = {},
): StyleEvidenceClaim => ({
  source,
  origin: source,
  version: "v1",
  rights: "cleared for private evaluation",
  scope: "recording",
  label,
  confidence: 0.8,
  ...extra,
});

describe("recording style evidence", () => {
  test("a specific recording claim retains source, version, confidence, and original label", () => {
    const result = decideStyleEvidence({
      recordingVersion: "v1",
      claims: [claim("catalog-a", "Rap Metal")],
    });
    assert.equal(result.primary?.style, "heavy");
    assert.deepEqual(result.primary?.evidence, [
      {
        source: "catalog-a",
        origin: "catalog-a",
        version: "v1",
        rights: "cleared for private evaluation",
        scope: "recording",
        originalLabel: "Rap Metal",
        confidence: 0.8,
      },
    ]);
  });

  test("mixed language aliases deduplicate to one style while preserving both claims", () => {
    const result = decideStyleEvidence({
      recordingVersion: "v1",
      claims: [claim("apple", "Rap latino"), claim("local", "Latin Rap")],
    });
    assert.equal(result.primary?.style, "latinrap");
    assert.equal(result.primary?.evidence.length, 2);
  });

  test("album and artist claims are retained as hints but never rank as direct styles", () => {
    const result = decideStyleEvidence({
      recordingVersion: "v1",
      claims: [
        claim("album", "Grunge", { scope: "albumEdition" }),
        claim("artist", "Nu Metal", { scope: "artist" }),
      ],
    });
    assert.equal(result.primary, null);
    assert.equal(result.hints.length, 2);
  });

  test("broad family labels remain visible but do not become a specific style", () => {
    const result = decideStyleEvidence({
      recordingVersion: "v1",
      claims: [claim("catalog", "Rock")],
    });
    assert.equal(result.primary, null);
    assert.equal(result.hints[0]?.originalLabel, "Rock");
  });

  test("higher confidence ranks first and additional recording styles remain separate", () => {
    const result = decideStyleEvidence({
      recordingVersion: "v1",
      claims: [
        claim("a", "Nu Metal", { confidence: 0.7 }),
        claim("b", "Grunge", { confidence: 0.9 }),
      ],
    });
    assert.equal(result.primary?.style, "hardrockgrunge");
    assert.deepEqual(
      result.additional.map((item) => item.style),
      ["heavy"],
    );
  });

  test("equally confident conflicting styles on one version abstain from a primary style", () => {
    const result = decideStyleEvidence({
      recordingVersion: "v1",
      claims: [
        claim("catalog", "Nu Metal", { confidence: 0.9 }),
        claim("catalog", "Grunge", { confidence: 0.9 }),
      ],
    });
    assert.equal(result.primary, null);
    assert.equal(result.conflicting, true);
    assert.deepEqual(
      result.additional.map((item) => item.style),
      ["heavy", "hardrockgrunge"],
    );
  });

  test("a listener edit wins and an explicit clear blocks every catalog claim", () => {
    const claims = [claim("catalog", "Grunge", { confidence: 1 })];
    const edited = decideStyleEvidence({
      recordingVersion: "v1",
      listenerChoice: { kind: "set", label: "Nu Metal" },
      claims,
    });
    assert.equal(edited.primary?.style, "heavy");
    assert.equal(edited.primary?.evidence[0]?.source, "listener");

    const cleared = decideStyleEvidence({
      recordingVersion: "v1",
      listenerChoice: { kind: "clear" },
      claims,
    });
    assert.equal(cleared.primary, null);
    assert.equal(cleared.cleared, true);
  });
});

test("a higher confidence claim for another edition cannot displace this recording", () => {
  const result = decideStyleEvidence({
    recordingVersion: "studio",
    claims: [
      claim("a", "Nu Metal", { version: "live", confidence: 1 }),
      claim("b", "Grunge", { version: "studio", confidence: 0.7 }),
    ],
  });
  assert.equal(result.primary?.style, "hardrockgrunge");
  assert.equal(result.hints[0]?.version, "live");
});
