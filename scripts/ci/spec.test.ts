// ci: always
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { citationProblems, readCiting, readSpec, sizeProblems } from "./spec.ts";

const areaText = [
  "## Karaoke",
  "- **Word timings (#1840).** Kept by line.",
  "## User stories: Playback",
  "22. As a user, I want gapless playback. **Undo of a skip.** One tap.",
  "    22a. As a user, I want songs to crossfade.",
  "## Modules",
  "7. **Sync service** runs on Workers.",
].join("\n");
const spec = new Map([
  [
    "docs/spec.md",
    "## Goal: fewer skips\n- **Track** is one song.\n- [lyrics.md](spec/lyrics.md): Karaoke.\n- [security.md](spec/security.md): Security.",
  ],
  ["docs/spec/lyrics.md", areaText],
  ["docs/spec/security.md", "## Security (the service)\n- **Recovery.** Rotate it."],
]);
const cited = (text: string) => citationProblems(spec, new Map([["src/a.ts", text]]));

describe("the spec's size", () => {
  it("is within every file's limit", () => {
    assert.deepEqual(sizeProblems(readSpec()), []);
  });

  it("fails past a file's limit, and says to cut or split", () => {
    const file = new Map([["docs/spec/dj.md", "one two\nthree"]]);
    assert.deepEqual(sizeProblems(file, { "docs/spec/dj.md": 3 }), []);
    const [problem, ...rest] = sizeProblems(file, { "docs/spec/dj.md": 2 });
    assert.deepEqual(rest, []);
    assert.match(problem ?? "", /docs\/spec\/dj\.md has 3 words.* 2.*[Cc]ut.*split.*raise/s);
  });

  it("needs a limit for each file, and a file for each limit", () => {
    const [missing, stale] = sizeProblems(new Map([["docs/spec/new.md", "one"]]), {
      "docs/spec/old.md": 5,
    });
    assert.match(missing ?? "", /docs\/spec\/new\.md has no limit/);
    assert.match(stale ?? "", /docs\/spec\/old\.md/);
  });
});

describe("what cites the spec", () => {
  it("names only sections, bold leads and stories it has", () => {
    assert.deepEqual(citationProblems(readSpec(), readCiting()), []);
  });

  it("passes for each form in use", () => {
    for (const text of [
      "(docs/spec.md)",
      "(docs/spec.md, Karaoke): the words",
      '(docs/spec.md, "karaoke")',
      'docs/spec.md "Karaoke"',
      "docs/spec.md › Goal).",
      "`docs/spec.md` › Security › Recovery.",
      '(docs/spec.md, "Karaoke" › Word timings, #1840)',
      '(docs/spec.md, "Karaoke › Word timings")',
      "(docs/spec.md, Undo of a skip)",
      "(docs/spec/security.md › Recovery)",
      "(docs/spec.md, Karaoke and Security)",
      "(docs/spec.md, Karaoke 3 and 4)",
      "(docs/spec.md, stories 22 and 22a)",
      " * Timed words (docs/spec.md, Word\n * timings)",
      "// Timed words (docs/spec.md, story\n// 22a)",
      'See "Karaoke" and "Track" in `docs/spec.md`.',
      "<!-- docs/spec.md, Karaoke -->",
    ])
      assert.deepEqual(cited(text), [], text);
  });

  it("skips what may be prose, code or another spec", () => {
    for (const text of [
      "docs/spec.md, which holds the glossary",
      "docs/spec.md, AGENTS.md and the code",
      "`docs/spec.md` › Security applies here.",
      '["docs/spec.md", "README.md"]',
      '"(docs/spec.md, Build and " + "CI)"',
      "docs/spec-desktop.md, Audio engine",
      " * (docs/spec.md)\n *\n * Gone",
    ])
      assert.deepEqual(cited(text), [], text);
  });

  it("fails for a section, lead or story the spec lacks", () => {
    for (const [text, name] of [
      ["(docs/spec.md, Gone)", "Gone"],
      ['(docs/spec.md, "Gone")', "Gone"],
      ['docs/spec.md "Gone"', "Gone"],
      ["docs/spec.md › Gone).", "Gone"],
      ["`docs/spec.md` › Gone applies here.", "Gone applies here"],
      ["(docs/spec.md, Karaoke › Gone)", "Gone"],
      ['(docs/spec.md, "Karaoke", Gone)', "Gone"],
      ['(docs/spec.md, "Karaoke › Gone")', "Gone"],
      ["(docs/spec.md, Karaoke and Gone)", "Karaoke and Gone"],
      ["(docs/spec.md, Karaoke switch)", "Karaoke switch"],
      [" * Timed (docs/spec.md, Gone\n * section)", "Gone section"],
      ["(docs/spec.md, story 22b)", "story 22b"],
      ["(docs/spec.md, story 7)", "story 7"],
      ["(docs/spec.md, stories 22a–22c)", "story 22c"],
      ["(docs/spec.md, Karaoke, story 23)", "story 23"],
      ["(docs/spec/security.md › Karaoke)", "Karaoke"],
      ['See "Karaoke" and "Gone" in `docs/spec.md`.', "Gone"],
      ["<!-- docs/spec.md, Gone -->", "Gone"],
    ] as const) {
      const problems = cited(`first line\n${text}`);
      assert.equal(problems.length, 1, text);
      assert.match(problems[0] ?? "", /^src\/a\.ts:2 /, text);
      assert.ok(problems[0]?.includes(`"${name}"`), `${text}: ${problems[0]}`);
      assert.match(problems[0] ?? "", /in quotes/);
    }
  });

  it("fails for an area file that isn't there", () => {
    assert.match(cited("(docs/spec/gone.md)")[0] ?? "", /docs\/spec\/gone\.md/);
  });

  it("fails for a section the map gives to an area that lacks it", () => {
    const map = [
      "- [lyrics.md](spec/lyrics.md): Karaoke (words; times); Playback; Security. Stories 1 to 2.",
      "- [security.md](spec/security.md): Security.",
    ].join("\n");
    const problems = citationProblems(new Map([...spec, ["docs/spec.md", map]]), new Map());
    assert.equal(problems.length, 1);
    assert.match(problems[0] ?? "", /docs\/spec\.md:1 cites "Security".*docs\/spec\/lyrics\.md/);
  });

  it("fails for an area file the map leaves out", () => {
    const problems = citationProblems(
      new Map([...spec, ["docs/spec/new.md", "## New"]]),
      new Map(),
    );
    assert.equal(problems.length, 1);
    assert.match(problems[0] ?? "", /docs\/spec\/new\.md.*map/);
  });
});
