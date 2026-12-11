import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

import {
  artistAwardsShown,
  catalogueOf,
  wikidataArtistMatch,
  wikidataArtistQuery,
  wikidataAwardWins,
  wikidataAwards,
  wikidataAwardsQuery,
  lookUpWikidataAwards,
  WIKIDATA_AWARDS_LOOKUP,
  wikipediaAwardWins,
  wikipediaAwardsTitle,
  wikipediaAwardsUrl,
  wikidataAwardsTitleQuery,
  type WikidataAwardWin,
} from "./index.ts";

/** Wikidata's answers, recorded from its public SPARQL endpoint (twenty one pilots' on 2026-12-11, the rest on 2026-12-10). */
const recorded = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/wikidata/${name}.json`, import.meta.url), "utf8"));

/** Adele's awards, asked by her YouTube channel id. */
const ADELE = recorded("adele.awards");
/** twenty one pilots' awards: one statement holds Top Rock Album for two works. */
const PILOTS = recorded("twentyonepilots.awards");

const winsOf = (answer: unknown): readonly WikidataAwardWin[] => {
  const read = wikidataAwardWins(answer);
  assert.equal(read.status, "found");
  return read.status === "found" ? read.wins : [];
};

describe("wikidataAwardWins", () => {
  test("reads each award statement once, with its group, year and work", () => {
    const read = wikidataAwardWins(ADELE);
    assert.equal(read.status, "found");
    if (read.status !== "found") return;
    assert.equal(read.item, "Q23215");
    // 23 rows: three statements come twice, their award both part of and an instance of the Grammys.
    assert.equal(read.wins.length, 20);
    const skyfall = read.wins.find((win) => win.award.id === "Q112243");
    assert.deepEqual(skyfall, {
      award: {
        id: "Q112243",
        labels: {
          en: "Academy Award for Best Original Song",
          pt: "Oscar de melhor canção original",
        },
      },
      group: { id: "Q19020", labels: { en: "Academy Awards", pt: "Oscar" } },
      year: 2013,
      work: { en: "Skyfall", pt: "Skyfall" },
    });
  });

  test("a statement for two works is two wins, one per work", () => {
    const wins = winsOf(PILOTS);
    assert.equal(wins.length, 10);
    assert.deepEqual(
      wins
        .filter((win) => win.award.id === "Q28454278")
        .map((win) => win.work?.en)
        .sort(),
      ["Blurryface", "Scaled and Icy"],
    );
  });

  test("a win without a year or a work keeps null for them, and one in no group has none", () => {
    const odeon = winsOf(ADELE).find((win) => win.award.id === "Q6085006");
    assert.deepEqual(odeon, {
      award: { id: "Q6085006", labels: { en: "Premios Odeón", pt: "Premios Odeón" } },
      group: null,
      year: null,
      work: null,
    });
  });

  test("an artist found without awards has none", () => {
    const answer = {
      head: { vars: ["item", "st"] },
      results: {
        bindings: [{ item: { type: "uri", value: "http://www.wikidata.org/entity/Q1" } }],
      },
    };
    assert.deepEqual(wikidataAwardWins(answer), { status: "found", item: "Q1", wins: [] });
  });

  test("nobody with that channel id is no match", () => {
    assert.deepEqual(wikidataAwardWins(recorded("nobody.awards")), { status: "unmatched" });
  });

  test("an answer that isn't SPARQL's can't be read", () => {
    assert.deepEqual(wikidataAwardWins({ error: "timeout" }), { status: "unreadable" });
    assert.deepEqual(wikidataAwardWins("<html>"), { status: "unreadable" });
  });
});

describe("wikidataAwards", () => {
  test("groups the wins by award, the award with the most wins first", () => {
    const awards = wikidataAwards(winsOf(ADELE), "en");
    assert.deepEqual(
      awards.map(({ award, wins }) => `${award} ${wins.length}`),
      [
        "Grammy Awards 13",
        // One win each: the latest year first.
        "Time 100 1",
        "BRIT Awards 1",
        // 2013 thrice: by name.
        "Academy Awards 1",
        "Golden Globes 1",
        "Member of the Order of the British Empire 1",
        "Critics' Choice Awards 1",
        // No year: last.
        "Premios Odeón 1",
      ],
    );
  });

  test("an award's wins come newest first, with their category, work and distinct years", () => {
    const grammys = wikidataAwards(winsOf(ADELE), "en")[0]!;
    assert.deepEqual(grammys.years, [2017, 2014, 2013, 2012, 2009]);
    assert.deepEqual(grammys.wins.slice(0, 3), [
      { category: "Grammy Award for Album of the Year", year: 2017, work: "25" },
      { category: "Grammy Award for Best Pop Vocal Album", year: 2017, work: "25" },
      { category: "Grammy Award for Record of the Year", year: 2017, work: "Hello" },
    ]);
    assert.deepEqual(grammys.wins.at(-1), {
      category: "Grammy Award for Best New Artist",
      year: 2009,
      work: null,
    });
  });

  test("an award in no group is its own row, with no category under it", () => {
    const odeon = wikidataAwards(winsOf(ADELE), "en").at(-1)!;
    assert.deepEqual(odeon, {
      id: "Q6085006",
      award: "Premios Odeón",
      years: [],
      wins: [{ category: null, year: null, work: null }],
    });
  });

  test("labels are in the app's language, falling back to English", () => {
    const awards = wikidataAwards(winsOf(ADELE), "pt-BR");
    const brits = awards.find((award) => award.id === "Q223313")!;
    assert.equal(brits.award, "Brit Awards");
    // The category has no Portuguese label; the Brazilian one comes before the Portuguese.
    assert.equal(brits.wins[0]!.category, "Brit Award for British Female Solo Artist");
    assert.equal(awards.find((award) => award.id === "Q19020")!.award, "Oscar");
  });

  test("a win with no label in either language is left out", () => {
    const win: WikidataAwardWin = {
      award: { id: "Q9", labels: {} },
      group: null,
      year: 2020,
      work: null,
    };
    assert.deepEqual(wikidataAwards([win], "en"), []);
  });

  test("no wins, no awards", () => {
    assert.deepEqual(wikidataAwards([], "en"), []);
  });
});

describe("the name fallback", () => {
  test("takes the one musician or musical group with that name", () => {
    assert.equal(wikidataArtistMatch(recorded("adele.name")), "Q23215");
  });

  test("refuses a name two musicians or groups share", () => {
    // Nirvana: the American band, the British band, and a third.
    assert.equal(wikidataArtistMatch(recorded("nirvana.name")), null);
  });

  test("refuses a name nobody in music has, and an unreadable answer", () => {
    assert.equal(
      wikidataArtistMatch({ head: { vars: ["item"] }, results: { bindings: [] } }),
      null,
    );
    assert.equal(wikidataArtistMatch(null), null);
  });
});

describe("the queries", () => {
  test("ask by the YouTube channel id alone, and refuse one that isn't an id", () => {
    const query = wikidataAwardsQuery({ channelId: "UCsRM0YB_dabtEPGPTKo-gcw" })!;
    assert.match(query, /\?item wdt:P2397 "UCsRM0YB_dabtEPGPTKo-gcw" \./);
    assert.equal(wikidataAwardsQuery({ channelId: 'UC" } ?x ?y ?z { "' }), null);
    assert.equal(wikidataAwardsQuery({ item: "Q1; DROP" }), null);
    assert.match(wikidataAwardsQuery({ item: "Q23215" })!, /VALUES \?item \{ wd:Q23215 \}/);
  });

  test("send the name as one string literal", () => {
    assert.match(wikidataArtistQuery(' Guns "N" Roses ')!, /"Guns \\"N\\" Roses"@en/);
    assert.equal(wikidataArtistQuery("  "), null);
  });

  test("ask each name as given and in Title Case, each once", () => {
    const query = wikidataArtistQuery(["twenty one pilots", " Twenty One Pilots", ""])!;
    assert.match(query, /"twenty one pilots"@en/);
    assert.equal(query.match(/"Twenty One Pilots"@en /g)?.length, 1);
    assert.match(wikidataArtistQuery("the beatles")!, /"The Beatles"@mul/);
    assert.equal(wikidataArtistQuery(["", " "]), null);
  });
});

describe("lookUpWikidataAwards", () => {
  const NOW = 1_800_000_000_000;
  const EMPTY = recorded("nobody.awards");
  /** Answers each query by what it asks, and records them. */
  const wikidata = (answers: { channel: unknown; name?: unknown; item?: unknown }) => {
    const sent: string[] = [];
    const ask = async (query: string): Promise<unknown> => {
      sent.push(query);
      if (query.includes("wdt:P2397")) return answers.channel;
      if (query.includes("rdfs:label ?name")) return answers.name;
      return answers.item;
    };
    return { sent, ask };
  };
  const ARTIST = { browseId: "UCsRM0YB_dabtEPGPTKo-gcw", name: "Adele" };

  test("asks by the YouTube channel id first, and stops there when Wikidata knows it", async () => {
    const { sent, ask } = wikidata({ channel: ADELE });
    const kept = await lookUpWikidataAwards(ARTIST, ask, () => NOW);
    assert.equal(kept.outcome, "found");
    assert.equal(kept.checkedAt, NOW);
    assert.equal(kept.outcome === "found" ? kept.wins.length : 0, 20);
    assert.equal(sent.length, 1);
    assert.doesNotMatch(sent[0]!, /Adele/);
  });

  test("falls back to the name, then asks for the one artist it found", async () => {
    const { sent, ask } = wikidata({ channel: EMPTY, name: recorded("adele.name"), item: ADELE });
    const kept = await lookUpWikidataAwards(ARTIST, ask, () => NOW);
    assert.equal(kept.outcome, "found");
    assert.equal(sent.length, 3);
    assert.match(sent[1]!, /"Adele"@en/);
    assert.match(sent[2]!, /wd:Q23215/);
    assert.doesNotMatch(sent[1]! + sent[2]!, /UCsRM0YB/);
  });

  test("a name two artists share is no match, with nothing more asked", async () => {
    const { sent, ask } = wikidata({ channel: EMPTY, name: recorded("nirvana.name") });
    const kept = await lookUpWikidataAwards(
      { browseId: "UC-nirvana", name: "Nirvana" },
      ask,
      () => NOW,
    );
    assert.deepEqual(kept, {
      outcome: "unmatched",
      checkedAt: NOW,
      lookup: WIKIDATA_AWARDS_LOOKUP,
    });
    assert.equal(sent.length, 2);
  });

  test("the name fallback also asks the name YouTube Music's page gives", async () => {
    const { sent, ask } = wikidata({ channel: EMPTY, name: recorded("adele.name"), item: ADELE });
    const kept = await lookUpWikidataAwards(
      { browseId: "UCnX0L9QiftAcWdzeBx31xCw", name: "21 pilots", pageName: "Twenty One Pilots" },
      ask,
      () => NOW,
    );
    assert.equal(kept.outcome, "found");
    assert.match(sent[1]!, /"21 pilots"@en/);
    assert.match(sent[1]!, /"Twenty One Pilots"@en/);
  });

  test("an answer that can't be read fails the lookup, so nothing is saved", async () => {
    const { ask } = wikidata({ channel: "<html>" });
    await assert.rejects(lookUpWikidataAwards(ARTIST, ask, () => NOW));
  });
});

describe("Wikipedia awards", () => {
  const page = (name: string): unknown =>
    JSON.parse(readFileSync(new URL(`./fixtures/wikipedia/${name}.json`, import.meta.url), "utf8"));
  test("asks only for the page title and resolves the P2354 or article title", () => {
    assert.match(wikidataAwardsTitleQuery("Q23215")!, /wdt:P2354/);
    assert.equal(wikidataAwardsTitleQuery("not-an-item"), null);
    assert.equal(
      wikipediaAwardsTitle({ results: { bindings: [{ artistTitle: { value: "Adele" } }] } }),
      "List of awards and nominations received by Adele",
    );
    assert.equal(
      wikipediaAwardsTitle({
        results: {
          bindings: [
            { listTitle: { value: "List of awards and nominations received by the Beatles" } },
          ],
        },
      }),
      "List of awards and nominations received by the Beatles",
    );
    const url = new URL(wikipediaAwardsUrl("Adele awards"));
    assert.equal(url.searchParams.get("page"), "Adele awards");
    assert.equal(url.searchParams.get("action"), "parse");
    assert.equal(url.searchParams.get("prop"), "wikitext");
  });

  test("reads twenty one pilots' single table and Adele's per-ceremony tables", () => {
    assert.equal(wikipediaAwardWins(page("twenty-one-pilots"), ["twenty one pilots"])?.length, 47);
    assert.equal(wikipediaAwardWins(page("adele"), ["Adele"])?.length, 178);
    const first = wikipediaAwardWins(page("twenty-one-pilots"), ["twenty one pilots"])?.[0];
    assert.ok(first?.award);
    assert.ok(first?.year !== null && first?.year !== undefined);
  });

  test("an unreadable parse answer and a page without a readable win have no wins", () => {
    assert.equal(wikipediaAwardWins({ error: { code: "missingtitle" } }), null);
    assert.equal(wikipediaAwardWins({ parse: { wikitext: "plain text" } }), null);
  });
});

/** Adele's awards as About groups them, in English. */
const adele = () => wikidataAwards(winsOf(ADELE), "en");

describe("artistAwardsShown", () => {
  const en = catalogueOf("en");
  const ptBr = catalogueOf("pt-BR");

  test("the heading counts every win, and four awards show until Show more", () => {
    const shown = artistAwardsShown(adele(), false, en);
    assert.equal(shown.heading, "Awards · 20");
    assert.deepEqual(
      shown.rows.map((row) => row.award),
      ["Grammy Awards", "Time 100", "BRIT Awards", "Academy Awards"],
    );
    assert.equal(shown.toggle, "Show more");
  });

  test("Show more lists them all, and Show less folds them again", () => {
    const shown = artistAwardsShown(adele(), true, en);
    assert.equal(shown.rows.length, 8);
    assert.equal(shown.toggle, "Show less");
  });

  test("four awards or fewer need no toggle", () => {
    const shown = artistAwardsShown(adele().slice(0, 4), false, en);
    assert.equal(shown.rows.length, 4);
    assert.equal(shown.toggle, null);
  });

  test("an award's line says its wins and the years they came in, newest first", () => {
    const [grammys] = artistAwardsShown(adele(), false, en).rows;
    assert.equal(grammys!.id, "Q41254");
    assert.equal(grammys!.line, "13 wins · 2017, 2014, 2013, 2012, 2009");
    const odeon = artistAwardsShown(adele(), true, en).rows.at(-1)!;
    assert.equal(odeon.line, "1 win");
  });

  test("an award's wins list the year, then the category and the work", () => {
    const [grammys] = artistAwardsShown(adele(), false, en).rows;
    assert.deepEqual(grammys!.wins[0], {
      year: "2017",
      text: "Grammy Award for Album of the Year · 25",
    });
    assert.deepEqual(grammys!.wins.at(-1), {
      year: "2009",
      text: "Grammy Award for Best New Artist",
    });
  });

  test("a win with no year, category or work lists nothing, so its row has nothing to open", () => {
    const odeon = artistAwardsShown(adele(), true, en).rows.at(-1)!;
    assert.equal(odeon.line, "1 win");
    assert.deepEqual(odeon.wins, []);
    const pilots = artistAwardsShown(wikidataAwards(winsOf(PILOTS), "en"), true, en);
    assert.equal(pilots.heading, "Awards · 10");
    const song = pilots.rows.find((row) => row.award === "Billboard Music Award for Top Rock Song");
    assert.deepEqual(song!.wins, [{ year: "", text: "Heathens" }]);
  });

  test("speaks the app's language", () => {
    const shown = artistAwardsShown(wikidataAwards(winsOf(ADELE), "pt-BR"), false, ptBr);
    assert.equal(shown.heading, "Prêmios · 20");
    assert.equal(shown.toggle, "Ver mais");
    assert.match(shown.rows[0]!.line, /^13 vitórias · 2017/);
  });
});
