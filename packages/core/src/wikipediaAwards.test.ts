import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

import {
  artistAwards,
  artistAwardsShown,
  catalogueOf,
  wikipediaAwardWins,
  wikipediaAwardsTitle,
  wikipediaAwardsTitleQuery,
  wikipediaAwardsUrl,
  type WikipediaAwardWin,
} from "./index.ts";

/** Wikipedia's pages and Wikidata's title answers, recorded on 2026-12-11. */
const recorded = (path: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/${path}.json`, import.meta.url), "utf8"));

const winsOf = (page: string, name: string): readonly WikipediaAwardWin[] => {
  const read = wikipediaAwardWins(recorded(`wikipedia/${page}`), [name]);
  assert.equal(read.status, "found");
  return read.status === "found" ? read.wins : [];
};

const PILOTS = () => winsOf("twenty-one-pilots", "Twenty One Pilots");

describe("wikipediaAwardsTitle", () => {
  test("builds the list's title from the artist's article", () => {
    assert.deepEqual(wikipediaAwardsTitle(recorded("wikidata/twentyonepilots.title")), {
      status: "found",
      title: "List of awards and nominations received by Twenty One Pilots",
    });
  });

  test("takes Wikidata's has list article when there is one", () => {
    assert.deepEqual(wikipediaAwardsTitle(recorded("wikidata/beatles.title")), {
      status: "found",
      title: "List of awards and nominations received by the Beatles",
    });
  });

  test("no article is no title, an answer that isn't SPARQL's can't be read", () => {
    assert.deepEqual(wikipediaAwardsTitle({ results: { bindings: [] } }), { status: "none" });
    assert.deepEqual(wikipediaAwardsTitle("<html>"), { status: "unreadable" });
    assert.equal(wikipediaAwardsTitleQuery({ item: "Q1 } DELETE" }), null);
    assert.match(wikipediaAwardsTitleQuery({ item: "Q7857806" })!, /wd:Q7857806/);
  });

  test("asks by the YouTube channel ids alone, each once, and sends none that isn't an id", () => {
    const id = "UCsRM0YB_dabtEPGPTKo-gcw";
    const query = wikipediaAwardsTitleQuery({ channelIds: [id, id, "", 'UC" } ?x ?y ?z { "'] })!;
    assert.match(query, /VALUES \?channel \{ "UCsRM0YB_dabtEPGPTKo-gcw" \}/);
    assert.equal(wikipediaAwardsTitleQuery({ channelIds: ["", 'UC" }'] }), null);
  });

  test("asks Wikipedia for the page's wikitext by its title alone", () => {
    const url = new URL(wikipediaAwardsUrl("List of awards and nominations received by Adele"));
    assert.equal(url.origin + url.pathname, "https://en.wikipedia.org/w/api.php");
    assert.equal(url.searchParams.get("page"), "List of awards and nominations received by Adele");
    assert.equal(url.searchParams.get("prop"), "wikitext");
    assert.equal(url.searchParams.get("redirects"), "1");
  });
});

describe("wikipediaAwardWins", () => {
  test("reads one table with a ceremony column, every win and no nomination", () => {
    const wins = PILOTS();
    assert.equal(wins.length, 47);
    assert.deepEqual(wins[0], {
      award: "Alternative Press Music Awards",
      category: "Artist of the Year",
      year: 2016,
      work: null,
    });
    assert.deepEqual(wins[1], {
      award: "Alternative Press Music Awards",
      category: "Album of the Year",
      year: 2016,
      work: "Blurryface",
    });
  });

  test("carries a ceremony, year or nominee down the rows it spans", () => {
    const amas = PILOTS().filter((win) => win.award === "American Music Awards");
    assert.equal(amas.length, 6);
    assert.ok(amas.every((win) => win.year !== null));
  });

  test("reads a table per ceremony, the heading naming it", () => {
    const wins = winsOf("adele", "Adele");
    assert.equal(wins.length, 179);
    assert.deepEqual(wins[0], {
      award: "Academy Awards",
      category: "Best Original Song",
      year: 2013,
      work: "Skyfall",
    });
    assert.equal(wins.filter((win) => win.award === "Grammy Awards").length, 16);
    assert.equal(winsOf("beatles", "The Beatles").length, 85);
  });

  test("a nominee cell naming the artist is no work, whatever its capitals or article", () => {
    const awit = winsOf("beatles", "the beatles").find((win) => win.award === "Awit Awards");
    assert.equal(awit?.work, null);
  });

  test("no page, and a page without a win Wave can read, are none; anything else unreadable", () => {
    assert.deepEqual(wikipediaAwardWins(recorded("wikipedia/missing"), []), { status: "none" });
    assert.deepEqual(wikipediaAwardWins({ parse: { wikitext: "No table." } }, []), {
      status: "none",
    });
    assert.deepEqual(wikipediaAwardWins("<html>", []), { status: "unreadable" });
    assert.deepEqual(wikipediaAwardWins({ error: { code: "ratelimited" } }, []), {
      status: "unreadable",
    });
  });
});

describe("Wikipedia's awards in About", () => {
  const kept = (wins: readonly WikipediaAwardWin[]) =>
    artistAwards({ outcome: "found", source: "wikipedia", checkedAt: 0, wins }, "pt-BR");

  test("groups the wins by ceremony, the most won first, and names Wikipedia", () => {
    const shown = artistAwardsShown(kept(PILOTS()), false, catalogueOf("pt-BR"));
    assert.equal(shown.heading, "Prêmios · 47");
    assert.deepEqual(
      shown.rows.map((row) => row.award),
      ["iHeartRadio Music Awards", "Billboard Music Awards", "American Music Awards", "BMI Awards"],
    );
    assert.equal(shown.source, "Fonte: Wikipedia");
  });

  test("an award's wins list the year, then the category and the work, in English", () => {
    const shown = artistAwardsShown(kept(PILOTS()), true, catalogueOf("pt-BR"));
    const grammys = shown.rows.find((row) => row.award === "Grammy Awards")!;
    assert.equal(grammys.line, "1 vitória · 2017");
    assert.deepEqual(grammys.wins, [
      { year: "2017", text: "Best Pop Duo/Group Performance · Stressed Out" },
    ]);
  });

  test("Wikidata's awards still name Wikidata", () => {
    const shown = artistAwardsShown(
      artistAwards({ outcome: "found", checkedAt: 0, wins: [] }, "en"),
      false,
      catalogueOf("en"),
    );
    assert.equal(shown.source, "Source: Wikidata");
  });
});
