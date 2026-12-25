import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { GENRE_DECISION_REASONS, decideGenre } from "./index.ts";
import type { GenreClaim } from "./index.ts";

/** A synthetic catalog claim: one origin, seen through one source. */
const claim = (
  origin: string,
  scope: GenreClaim["scope"],
  genres: readonly string[],
  extra: Partial<GenreClaim> = {},
): GenreClaim => ({
  source: origin,
  origin,
  version: "v1",
  rights: "CC0",
  scope,
  genres,
  ...extra,
});

describe("Genre evidence: local choices", () => {
  test("a manual primary wins over a file tag and every catalog claim", () => {
    const decision = decideGenre({
      manualPrimary: "Shoegaze",
      fileTag: ["Rock"],
      claims: [claim("catalog-a", "recording", ["Pop"], { reliable: true })],
    });
    assert.equal(decision.outcome, "confirmed");
    assert.equal(decision.reason, "manualPrimary");
    assert.equal(decision.local, true);
    assert.deepEqual(decision.genres, ["Shoegaze"]);
    assert.deepEqual(decision.evidence, [
      {
        source: "manualPrimary",
        origin: "listener",
        version: null,
        rights: "listener",
        scope: "recording",
      },
    ]);
  });

  test("a valid file tag wins over catalog claims, each of its values kept", () => {
    const decision = decideGenre({
      fileTag: ["Grunge; Alternative Rock"],
      claims: [claim("catalog-a", "recording", ["Pop"], { reliable: true })],
    });
    assert.equal(decision.outcome, "confirmed");
    assert.equal(decision.reason, "fileTag");
    assert.equal(decision.local, true);
    assert.deepEqual(decision.genres, ["Grunge", "Alternative Rock"]);
  });

  test("a placeholder file tag or manual primary is no choice: the catalog decides", () => {
    const decision = decideGenre({
      manualPrimary: "  ",
      fileTag: ["(17)", ""],
      claims: [claim("catalog-a", "recording", ["Pop"], { reliable: true })],
    });
    assert.equal(decision.local, false);
    assert.equal(decision.reason, "exactRecording");
    assert.deepEqual(decision.genres, ["Pop"]);
  });

  test("another listener's choice passed on by a catalog is never proof", () => {
    const decision = decideGenre({
      claims: [
        claim("listener-file", "recording", ["Jazz"], { reliable: true, local: true }),
        claim("listener-manual", "recording", ["Jazz"], { reliable: true, local: true }),
      ],
    });
    assert.equal(decision.outcome, "provisional");
    assert.equal(decision.reason, "localOnly");
    assert.equal(decision.local, false);
    assert.deepEqual(decision.genres, ["Jazz"]);
  });
});

describe("Genre evidence: catalog claims", () => {
  test("a reliable source for the exact recording confirms alone", () => {
    const decision = decideGenre({
      claims: [
        claim("musicbrainz", "recording", ["Bossa Nova"], { reliable: true, version: "2026-11" }),
      ],
    });
    assert.equal(decision.outcome, "confirmed");
    assert.equal(decision.reason, "exactRecording");
    assert.deepEqual(decision.genres, ["Bossa Nova"]);
    assert.deepEqual(decision.evidence, [
      {
        source: "musicbrainz",
        origin: "musicbrainz",
        version: "2026-11",
        rights: "CC0",
        scope: "recording",
      },
    ]);
  });

  test("each piece of evidence names the rights its claim was read under", () => {
    const decision = decideGenre({
      claims: [
        claim("catalog-a", "albumEdition", ["Pop"], { rights: "terms A" }),
        claim("catalog-a", "albumEdition", ["Pop"], { source: "mirror", rights: "terms B" }),
      ],
    });
    assert.equal(decision.outcome, "provisional");
    assert.deepEqual(
      decision.evidence.map((used) => [used.source, used.rights]),
      [
        ["catalog-a", "terms A"],
        ["mirror", "terms B"],
      ],
    );
  });

  test("a recording claim from an unreliable source stays provisional", () => {
    const decision = decideGenre({ claims: [claim("guesser", "recording", ["Soul"])] });
    assert.equal(decision.outcome, "provisional");
    assert.equal(decision.reason, "unconfirmedRecording");
    assert.deepEqual(decision.genres, ["Soul"]);
  });

  test("two independent sources agreeing on the genre and the exact album edition confirm", () => {
    const decision = decideGenre({
      claims: [
        claim("deezer", "albumEdition", ["Samba"], { edition: "edition-1" }),
        claim("discogs", "albumEdition", ["Samba", "MPB"], { edition: "edition-1" }),
      ],
    });
    assert.equal(decision.outcome, "confirmed");
    assert.equal(decision.reason, "agreeingEdition");
    assert.deepEqual(decision.genres, ["Samba"]);
    assert.deepEqual(
      decision.evidence.map((used) => used.origin),
      ["deezer", "discogs"],
    );
  });

  test("copies of one claim from a common origin count once", () => {
    const decision = decideGenre({
      claims: [
        claim("discogs", "albumEdition", ["Samba"], { edition: "edition-1" }),
        claim("discogs", "albumEdition", ["Samba"], {
          source: "mirror",
          edition: "edition-1",
        }),
      ],
    });
    assert.equal(decision.outcome, "provisional");
    assert.equal(decision.reason, "albumOnly");
    assert.deepEqual(decision.genres, ["Samba"]);
  });

  test("one album source alone, a Deezer album result included, is provisional", () => {
    const decision = decideGenre({
      claims: [claim("deezer", "albumEdition", ["Pop"], { edition: "edition-1" })],
    });
    assert.equal(decision.outcome, "provisional");
    assert.equal(decision.reason, "albumOnly");
    assert.deepEqual(decision.genres, ["Pop"]);
  });

  test("agreeing sources on different editions of the album don't confirm", () => {
    const decision = decideGenre({
      claims: [
        claim("deezer", "albumEdition", ["Pop"], { edition: "original" }),
        claim("discogs", "albumEdition", ["Pop"], { edition: "deluxe" }),
      ],
    });
    assert.equal(decision.outcome, "provisional");
    assert.equal(decision.reason, "albumOnly");
  });

  test("artist evidence is provisional, and the first claim given wins", () => {
    const artistOnly = decideGenre({
      claims: [claim("a", "artist", ["Funk"]), claim("b", "artist", ["Funk"])],
    });
    assert.equal(artistOnly.outcome, "provisional");
    assert.equal(artistOnly.reason, "artistOnly");
    assert.deepEqual(artistOnly.genres, ["Funk"]);

    const artist = claim("a", "artist", ["Funk"]);
    const album = claim("deezer", "albumEdition", ["Soul"], { edition: "edition-1" });
    const artistFirst = decideGenre({ claims: [artist, album] });
    assert.deepEqual([artistFirst.reason, artistFirst.genres], ["artistOnly", ["Funk"]]);
    const albumFirst = decideGenre({ claims: [album, artist] });
    assert.deepEqual([albumFirst.reason, albumFirst.genres], ["albumOnly", ["Soul"]]);
  });

  test("a reliable source for the recording wins over others that disagree", () => {
    const decision = decideGenre({
      claims: [
        claim("musicbrainz", "recording", ["Jazz"], { reliable: true }),
        claim("deezer", "albumEdition", ["Metal"], { edition: "edition-1" }),
        claim("discogs", "albumEdition", ["Metal"], { edition: "edition-1" }),
      ],
    });
    assert.equal(decision.outcome, "confirmed");
    assert.equal(decision.reason, "exactRecording");
    assert.deepEqual(decision.genres, ["Jazz"]);

    const two = decideGenre({
      claims: [
        claim("a", "recording", ["Reggae"], { reliable: true }),
        claim("b", "recording", ["Metalcore"], { reliable: true }),
      ],
    });
    assert.equal(two.outcome, "confirmed");
    assert.deepEqual(two.genres, ["Reggae"]);
  });

  test("a precise label takes a broad one's place in its family, whichever source gave it", () => {
    const confirmed = decideGenre({
      claims: [
        claim("a", "recording", ["Metal", "Jazz"], { reliable: true }),
        claim("b", "recording", ["Pop"], { reliable: true }),
        claim("c", "recording", ["Metalcore"], { reliable: true }),
      ],
    });
    assert.deepEqual(confirmed.genres, ["Metalcore", "Jazz"]);

    // A probable claim's precise label doesn't count as confirmed.
    const probable = decideGenre({
      claims: [
        claim("a", "recording", ["Metal"], { reliable: true }),
        claim("c", "artist", ["Metalcore"]),
      ],
    });
    assert.deepEqual([probable.outcome, probable.genres], ["confirmed", ["Metal"]]);
  });

  test("two sources on one edition that share no genre conflict", () => {
    const decision = decideGenre({
      claims: [
        claim("deezer", "albumEdition", ["Reggae"], { edition: "edition-1" }),
        claim("discogs", "albumEdition", ["Classical"], { edition: "edition-1" }),
      ],
    });
    assert.equal(decision.outcome, "conflicting");
  });

  test("a weak claim that disagrees doesn't stop a confirmation", () => {
    const decision = decideGenre({
      claims: [
        claim("musicbrainz", "recording", ["Jazz"], { reliable: true }),
        claim("deezer", "albumEdition", ["Pop"], { edition: "edition-1" }),
        claim("lastfm", "artist", ["Rock"]),
      ],
    });
    assert.equal(decision.outcome, "confirmed");
    assert.deepEqual(decision.genres, ["Jazz"]);
  });

  test("tied leaders are all kept", () => {
    const decision = decideGenre({
      claims: [
        claim("deezer", "albumEdition", ["House", "Techno"], { edition: "edition-1" }),
        claim("discogs", "albumEdition", ["Techno", "House"], { edition: "edition-1" }),
      ],
    });
    assert.equal(decision.outcome, "confirmed");
    assert.deepEqual(decision.genres, ["House", "Techno"]);
  });

  test("the first claim's genres are kept in its order, at most five in all", () => {
    const decision = decideGenre({
      claims: [
        claim("a", "recording", ["Samba", "Forró", "Axé", "Frevo", "Choro", "Pagode", "Baião"], {
          reliable: true,
        }),
        claim("b", "recording", ["Pagode", "Baião"], { reliable: true }),
      ],
    });
    assert.equal(decision.outcome, "confirmed");
    assert.deepEqual(decision.genres, ["Samba", "Forró", "Axé", "Frevo", "Choro"]);
  });

  test("no valid genre anywhere is unknown", () => {
    for (const claims of [[], [claim("a", "recording", ["", "(12)"], { reliable: true })]]) {
      const decision = decideGenre({ fileTag: [], claims });
      assert.equal(decision.outcome, "unknown");
      assert.equal(decision.reason, "noEvidence");
      assert.deepEqual(decision.genres, []);
      assert.deepEqual(decision.evidence, []);
    }
  });
});

describe("Genre evidence: families and styles", () => {
  test("sources that agree only on the family confirm the family, never a style", () => {
    const decision = decideGenre({
      claims: [
        claim("deezer", "albumEdition", ["Rock"], { edition: "edition-1" }),
        claim("discogs", "albumEdition", ["Grunge"], { edition: "edition-1" }),
      ],
    });
    assert.equal(decision.outcome, "confirmed");
    assert.deepEqual(decision.genres, ["Rock"]);
  });

  test("two different styles of one family confirm the family", () => {
    const decision = decideGenre({
      claims: [
        claim("deezer", "albumEdition", ["Nu Metal"], { edition: "edition-1" }),
        claim("discogs", "albumEdition", ["Death Metal"], { edition: "edition-1" }),
      ],
    });
    assert.equal(decision.outcome, "confirmed");
    assert.deepEqual(decision.genres, ["Metal"]);
  });

  test("a family-only label stays the family", () => {
    const decision = decideGenre({ fileTag: ["Rock"], claims: [] });
    assert.deepEqual(decision.genres, ["Rock"]);
    const provisional = decideGenre({ claims: [claim("lastfm", "artist", ["Metal"])] });
    assert.deepEqual(provisional.genres, ["Metal"]);
  });

  test("a confirmed style makes its family's own confirmation redundant", () => {
    const decision = decideGenre({
      claims: [
        claim("musicbrainz", "recording", ["Grunge"], { reliable: true }),
        claim("deezer", "albumEdition", ["Rock"], { edition: "edition-1" }),
        claim("discogs", "albumEdition", ["Rock"], { edition: "edition-1" }),
      ],
    });
    assert.equal(decision.outcome, "confirmed");
    assert.deepEqual(decision.genres, ["Grunge"]);
  });
});

test("the report order names each decision reason once", () => {
  assert.equal(new Set(GENRE_DECISION_REASONS).size, GENRE_DECISION_REASONS.length);
  for (const evidence of [
    { manualPrimary: "Jazz", claims: [] },
    { fileTag: ["Jazz"], claims: [] },
    { claims: [claim("catalog-a", "artist", ["Jazz"])] },
    { claims: [] },
  ])
    assert.ok(GENRE_DECISION_REASONS.includes(decideGenre(evidence).reason));
});
