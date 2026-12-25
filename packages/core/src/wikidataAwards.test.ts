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
  lookUpArtistAwards,
  WIKIDATA_AWARDS_LOOKUP,
  type ArtistAward,
  type ArtistAwardList,
  type WikidataAwardWin,
} from "./index.ts";

/** Wikidata's answers, recorded from its public SPARQL endpoint (twenty one pilots' on 2026-12-11, the titles and Michael Jackson's on 2026-12-25, the rest on 2026-12-10). */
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
  test("ask for the item's awards, and refuse one that isn't an id", () => {
    assert.equal(wikidataAwardsQuery("Q1; DROP"), null);
    assert.match(wikidataAwardsQuery("Q23215")!, /VALUES \?item \{ wd:Q23215 \}/);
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

describe("lookUpArtistAwards", () => {
  const NOW = 1_800_000_000_000;
  /** Wikipedia's pages, recorded from its API on 2026-12-11. */
  const page = (name: string): unknown =>
    JSON.parse(readFileSync(new URL(`./fixtures/wikipedia/${name}.json`, import.meta.url), "utf8"));
  /** Nobody has the channel id. */
  const EMPTY = { head: { vars: [] }, results: { bindings: [] } };
  /** Adele's item and article, asked by her channel id. */
  const ADELE_TITLE = recorded("adele.title");
  /** An item with no English article. */
  const NO_TITLE = {
    results: { bindings: [{ item: { value: "http://www.wikidata.org/entity/Q23215" } }] },
  };
  /** Answers each query by what it asks, and records them; Wikipedia's titles too. */
  const sources = (answers: {
    channel: unknown;
    name?: unknown;
    item?: unknown;
    title?: unknown;
    pages?: Readonly<Record<string, unknown>>;
  }) => {
    const sent: string[] = [];
    const titles: string[] = [];
    const ask = async (query: string): Promise<unknown> => {
      sent.push(query);
      if (query.includes("wdt:P2397")) return answers.channel;
      if (query.includes("rdfs:label ?name")) return answers.name;
      if (query.includes("wdt:P2354")) return answers.title ?? NO_TITLE;
      return answers.item;
    };
    const askWikipedia = async (title: string): Promise<unknown> => {
      titles.push(title);
      return answers.pages?.[title] ?? page("missing");
    };
    return { sent, titles, ask, askWikipedia };
  };
  const ARTIST = { browseId: "UCsRM0YB_dabtEPGPTKo-gcw", name: "Adele" };
  const ADELE_LIST = "List of awards and nominations received by Adele";

  test("takes Wikipedia's awards list when the artist has one", async () => {
    const { sent, titles, ask, askWikipedia } = sources({
      channel: ADELE_TITLE,
      pages: { [ADELE_LIST]: page("adele") },
    });
    const kept = await lookUpArtistAwards(ARTIST, ask, askWikipedia, () => NOW);
    assert.equal(kept.outcome, "found");
    if (kept.outcome !== "found") return;
    assert.equal(kept.source, "wikipedia");
    assert.equal(kept.lookup, WIKIDATA_AWARDS_LOOKUP);
    assert.equal(kept.wins.length, 179);
    assert.deepEqual(titles, [ADELE_LIST]);
    // Wikidata's awards aren't asked for.
    assert.equal(sent.length, 1);
  });

  test("the channel the page's Subscribe follows tells an artist from a namesake", async () => {
    const { sent, ask, askWikipedia } = sources({
      channel: recorded("michaeljackson.title"),
      name: recorded("michaeljackson.name"),
      item: ADELE,
    });
    // Two musicians have the name, so without the channel there is no match.
    assert.equal(wikidataArtistMatch(recorded("michaeljackson.name")), null);
    const kept = await lookUpArtistAwards(
      {
        browseId: "UCoIOOL7QKuBhQHVKL8y7BEQ",
        channelId: "UC5OrDvL9DscpcAstz7JnQGA",
        name: "Michael Jackson",
      },
      ask,
      askWikipedia,
      () => NOW,
    );
    assert.equal(kept.outcome, "found");
    assert.match(sent[0]!, /"UCoIOOL7QKuBhQHVKL8y7BEQ" "UC5OrDvL9DscpcAstz7JnQGA"/);
    assert.match(sent[1]!, /wd:Q2831 /);
    assert.doesNotMatch(sent.join(), /"Michael Jackson"/);
  });

  test("the Beatles' list comes from Wikidata's has list, as Wikipedia titles it", async () => {
    const list = "List of awards and nominations received by the Beatles";
    const { titles, ask, askWikipedia } = sources({
      channel: recorded("beatles.title"),
      pages: { [list]: page("beatles") },
    });
    const kept = await lookUpArtistAwards(
      { browseId: "UC2XdaAVUannpujzv32jcouQ", name: "The Beatles" },
      ask,
      askWikipedia,
      () => NOW,
    );
    assert.deepEqual(titles, [list]);
    assert.equal(kept.outcome === "found" ? kept.wins.length : 0, 85);
  });

  test("keeps Wikidata's awards when the artist has no awards list", async () => {
    const { titles, ask, askWikipedia } = sources({
      channel: ADELE_TITLE,
      item: ADELE,
    });
    const kept = await lookUpArtistAwards(ARTIST, ask, askWikipedia, () => NOW);
    assert.deepEqual(titles, [ADELE_LIST]);
    assert.equal(kept.outcome === "found" ? kept.source : null, "wikidata");
    assert.equal(kept.outcome === "found" ? kept.wins.length : 0, 20);
  });

  test("keeps Wikidata's awards when the list has no win Wave can read, or no article", async () => {
    const unread = sources({
      channel: ADELE_TITLE,
      item: ADELE,
      pages: { [ADELE_LIST]: { parse: { title: ADELE_LIST, wikitext: "No table here." } } },
    });
    const kept = await lookUpArtistAwards(ARTIST, unread.ask, unread.askWikipedia, () => NOW);
    assert.equal(kept.outcome === "found" ? kept.source : null, "wikidata");
    const untitled = sources({ channel: NO_TITLE, item: ADELE });
    const alone = await lookUpArtistAwards(ARTIST, untitled.ask, untitled.askWikipedia, () => NOW);
    assert.equal(alone.outcome === "found" ? alone.source : null, "wikidata");
    assert.deepEqual(untitled.titles, []);
  });

  test("asks by the YouTube channel id first, and stops there when Wikidata knows it", async () => {
    const { sent, ask, askWikipedia } = sources({ channel: NO_TITLE, item: ADELE });
    const kept = await lookUpArtistAwards(ARTIST, ask, askWikipedia, () => NOW);
    assert.equal(kept.outcome, "found");
    assert.equal(kept.checkedAt, NOW);
    assert.equal(sent.length, 2);
    assert.doesNotMatch(sent.join(), /Adele/);
  });

  test("falls back to the name, then asks for the one artist it found", async () => {
    const { sent, ask, askWikipedia } = sources({
      channel: EMPTY,
      name: recorded("adele.name"),
      title: ADELE_TITLE,
      item: ADELE,
    });
    const kept = await lookUpArtistAwards(ARTIST, ask, askWikipedia, () => NOW);
    assert.equal(kept.outcome, "found");
    assert.equal(sent.length, 4);
    assert.match(sent[1]!, /"Adele"@en/);
    assert.match(sent[2]!, /wd:Q23215/);
    assert.doesNotMatch(sent.slice(1).join(), /UCsRM0YB/);
  });

  test("a name two artists share is no match, with nothing more asked", async () => {
    const { sent, titles, ask, askWikipedia } = sources({
      channel: EMPTY,
      name: recorded("nirvana.name"),
    });
    const kept = await lookUpArtistAwards(
      { browseId: "UC-nirvana", name: "Nirvana" },
      ask,
      askWikipedia,
      () => NOW,
    );
    assert.deepEqual(kept, {
      outcome: "unmatched",
      checkedAt: NOW,
      lookup: WIKIDATA_AWARDS_LOOKUP,
    });
    assert.equal(sent.length, 2);
    assert.deepEqual(titles, []);
  });

  test("the name fallback also asks the name YouTube Music's page gives", async () => {
    const { sent, ask, askWikipedia } = sources({
      channel: EMPTY,
      name: recorded("adele.name"),
      title: ADELE_TITLE,
      item: ADELE,
    });
    const kept = await lookUpArtistAwards(
      { browseId: "UCnX0L9QiftAcWdzeBx31xCw", name: "21 pilots", pageName: "Twenty One Pilots" },
      ask,
      askWikipedia,
      () => NOW,
    );
    assert.equal(kept.outcome, "found");
    assert.match(sent[1]!, /"21 pilots"@en/);
    assert.match(sent[1]!, /"Twenty One Pilots"@en/);
  });

  test("an answer that can't be read fails the lookup, so nothing is saved", async () => {
    const wikidata = sources({ channel: "<html>" });
    await assert.rejects(
      lookUpArtistAwards(ARTIST, wikidata.ask, wikidata.askWikipedia, () => NOW),
    );
    const wikipedia = sources({
      channel: ADELE_TITLE,
      pages: { [ADELE_LIST]: "<html>" },
    });
    await assert.rejects(
      lookUpArtistAwards(ARTIST, wikipedia.ask, wikipedia.askWikipedia, () => NOW),
    );
    const title = sources({ channel: ADELE_TITLE, item: "<html>" });
    await assert.rejects(lookUpArtistAwards(ARTIST, title.ask, title.askWikipedia, () => NOW));
  });
});

/** Adele's awards as About groups them, in English. */
const adele = () => wikidataAwards(winsOf(ADELE), "en");
/** [awards] as Wikidata's list. */
const fromWikidata = (awards: readonly ArtistAward[]): ArtistAwardList => ({
  source: "wikidata",
  awards,
});

describe("artistAwardsShown", () => {
  const en = catalogueOf("en");
  const ptBr = catalogueOf("pt-BR");

  test("the heading counts every win, and four awards show until Show more", () => {
    const shown = artistAwardsShown(fromWikidata(adele()), false, en);
    assert.equal(shown.heading, "Awards · 20");
    assert.deepEqual(
      shown.rows.map((row) => row.award),
      ["Grammy Awards", "Time 100", "BRIT Awards", "Academy Awards"],
    );
    assert.equal(shown.toggle, "Show more");
  });

  test("Show more lists them all, and Show less folds them again", () => {
    const shown = artistAwardsShown(fromWikidata(adele()), true, en);
    assert.equal(shown.rows.length, 8);
    assert.equal(shown.toggle, "Show less");
  });

  test("four awards or fewer need no toggle", () => {
    const shown = artistAwardsShown(fromWikidata(adele().slice(0, 4)), false, en);
    assert.equal(shown.rows.length, 4);
    assert.equal(shown.toggle, null);
  });

  test("an award's line says its wins and the years they came in, newest first", () => {
    const [grammys] = artistAwardsShown(fromWikidata(adele()), false, en).rows;
    assert.equal(grammys!.id, "Q41254");
    assert.equal(grammys!.line, "13 wins · 2017, 2014, 2013, 2012, 2009");
    const odeon = artistAwardsShown(fromWikidata(adele()), true, en).rows.at(-1)!;
    assert.equal(odeon.line, "1 win");
  });

  test("an award's wins list the year, then the category and the work", () => {
    const [grammys] = artistAwardsShown(fromWikidata(adele()), false, en).rows;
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
    const odeon = artistAwardsShown(fromWikidata(adele()), true, en).rows.at(-1)!;
    assert.equal(odeon.line, "1 win");
    assert.deepEqual(odeon.wins, []);
    const pilots = artistAwardsShown(fromWikidata(wikidataAwards(winsOf(PILOTS), "en")), true, en);
    assert.equal(pilots.heading, "Awards · 10");
    const song = pilots.rows.find((row) => row.award === "Billboard Music Award for Top Rock Song");
    assert.deepEqual(song!.wins, [{ year: "", text: "Heathens" }]);
  });

  test("speaks the app's language", () => {
    const shown = artistAwardsShown(
      fromWikidata(wikidataAwards(winsOf(ADELE), "pt-BR")),
      false,
      ptBr,
    );
    assert.equal(shown.heading, "Prêmios · 20");
    assert.equal(shown.toggle, "Ver mais");
    assert.match(shown.rows[0]!.line, /^13 vitórias · 2017/);
  });
});
