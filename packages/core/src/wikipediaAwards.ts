/** Reads the English Wikipedia awards list used by an artist page (docs/spec.md, Artist page). */

/** English Wikipedia's public API. */
// not UI text: Wikipedia's API endpoint
export const WIKIPEDIA_API_URL = "https://en.wikipedia.org/w/api.php";

/** One win as Wikipedia writes it. */
export interface WikipediaAwardWin {
  readonly award: string;
  readonly category: string | null;
  readonly year: number | null;
  readonly work: string | null;
}

/** Groups plain Wikipedia wins by ceremony for About's existing award rows. */
export const wikipediaAwards = (wins: readonly WikipediaAwardWin[]) => {
  const groups = new Map<
    string,
    {
      id: string;
      award: string;
      wins: { category: string | null; year: number | null; work: string | null }[];
    }
  >();
  for (const win of wins) {
    const row = groups.get(win.award) ?? { id: win.award, award: win.award, wins: [] };
    row.wins.push({ category: win.category, year: win.year, work: win.work });
    groups.set(win.award, row);
  }
  return [...groups.values()].map((row) => ({
    ...row,
    years: [...new Set(row.wins.flatMap((win) => (win.year === null ? [] : [win.year])))].sort(
      (a, b) => b - a,
    ),
    wins: row.wins.sort((a, b) => (b.year ?? -Infinity) - (a.year ?? -Infinity)),
  }));
};

/** One artist's English Wikipedia awards title query. */
// not UI text: a SPARQL query
export const wikidataAwardsTitleQuery = (item: string): string | null =>
  /^Q[1-9][0-9]{0,11}$/.test(item)
    ? `SELECT ?listTitle ?artistTitle WHERE { VALUES ?item { wd:${item} } OPTIONAL { ?item wdt:P2354 ?list . ?listPage schema:about ?list ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?listTitle } OPTIONAL { ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?artistTitle } } LIMIT 1`
    : null;

/** Title to request, preferring the P2354 list sitelink, else the artist article title. */
export const wikipediaAwardsTitle = (answer: unknown): string | null => {
  if (typeof answer !== "object" || answer === null) return null;
  const results = (answer as { results?: { bindings?: unknown } }).results;
  if (!Array.isArray(results?.bindings)) return null;
  const row = results.bindings[0] as Record<string, { value?: unknown }> | undefined;
  const listTitle = row?.listTitle?.value;
  const artistTitle = row?.artistTitle?.value;
  if (typeof listTitle === "string" && listTitle.trim()) return listTitle.trim();
  return typeof artistTitle === "string" && artistTitle.trim()
    ? `List of awards and nominations received by ${artistTitle.trim()}`
    : null;
};

/** URL that asks for only the selected page's wikitext. */
export const wikipediaAwardsUrl = (title: string): string => {
  const url = new URL(WIKIPEDIA_API_URL);
  url.search = new URLSearchParams({
    action: "parse",
    page: title,
    prop: "wikitext",
    redirects: "1",
    format: "json",
    formatversion: "2",
  }).toString();
  return url.toString();
};

/** Wikipedia API port: receives one page title and returns its JSON answer. */
export type WikipediaAsk = (title: string) => Promise<unknown>;

/** Removes common wikitext markup and templates, leaving readable cell text. */
const plain = (source: string): string =>
  source
    .replace(/<ref\b[^>]*>[\s\S]*?<\/ref\s*>/gi, " ")
    .replace(/<ref\b[^>]*\/>/gi, " ")
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, "$1")
    .replace(/\[https?:\/\/[^\s\]]+\s+([^\]]+)\]/g, "$1")
    .replace(/'''''?([^']+?)'''''?/g, "$1")
    .replace(/\{\{[^{}]*\}\}/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();

const cellParts = (line: string): string[] =>
  line
    .replace(/^\s*\|[-}]?\s*/, "")
    .split(/\s*(?:\|\||!!)\s*/)
    .map((cell) => cell.replace(/^\s*\w+\s*=\s*/, "").trim());

/** Reads wins from a Wikipedia parse answer, or null when no supported awards table has wins. */
export const wikipediaAwardWins = (
  answer: unknown,
  artistNames: readonly string[] = [],
): WikipediaAwardWin[] | null => {
  if (typeof answer !== "object" || answer === null) return null;
  const parse = (answer as { parse?: { wikitext?: unknown } }).parse;
  const source = typeof parse?.wikitext === "string" ? parse.wikitext : null;
  if (source === null) return null;
  const normalizedNames = artistNames
    .map((name) => name.trim().toLocaleLowerCase())
    .filter(Boolean);
  const wins: WikipediaAwardWin[] = [];
  let ceremony = "";
  const sections = source.split(/^==+\s*(.*?)\s*==+\s*$/m);
  for (let section = 0; section < sections.length; section++) {
    if (section % 2 === 1) ceremony = plain(sections[section]!);
    const text = sections[section]!;
    const tables: string[] = text.match(/\{\|[\s\S]*?\|\}/g) ?? [];
    if (/\{\{\s*awards table\s*\}\}/i.test(text))
      tables.push(text.slice(text.search(/\{\{\s*awards table\s*\}\}/i)));
    for (const table of tables) {
      const lines = table.split(/\r?\n/);
      const templateLayout = /\{\{\s*awards table\s*\}\}/i.test(table);
      let headers: string[] = templateLayout
        ? ["year", "nominee / work", "category", "result"]
        : [];
      let rows: string[][] = [];
      let current: string[] = [];
      const flush = () => {
        if (current.length) rows.push(current);
        current = [];
      };
      for (const line of lines) {
        if (/^\s*!/.test(line)) {
          flush();
          if (/^\s*!\s*scope\s*=\s*row\b/i.test(line)) {
            const value = line.split("|").slice(1).join("|").trim();
            if (value) current.push(value);
          } else if (!templateLayout) {
            const content = line.includes("|")
              ? line.slice(line.indexOf("|") + 1).trim()
              : line.replace(/^\s*!/, "");
            headers = [...headers, ...cellParts(content)];
          }
        } else if (/^\s*\|-/.test(line)) flush();
        else if (/^\s*\|/.test(line) && !/^\s*\|\}/.test(line)) current.push(...cellParts(line));
      }
      flush();
      const header = headers.map((value) => plain(value).toLocaleLowerCase());
      const index = (...needles: RegExp[]) =>
        header.findIndex((value) => needles.some((needle) => needle.test(value)));
      const awardColumn = index(/award ceremony|ceremony|award(?!.*category)/);
      const yearColumn = index(/year/);
      const workColumn = index(/nominee|work/);
      const categoryColumn = index(/category|award/);
      const resultColumn = index(/result/);
      if (
        yearColumn < 0 ||
        resultColumn < 0 ||
        categoryColumn < 0 ||
        (awardColumn < 0 && !templateLayout)
      )
        continue;
      let carried: string[] = [];
      for (const cells of rows) {
        const expanded = [...carried];
        cells.forEach((value, i) => {
          expanded[i] = value;
        });
        carried = expanded;
        const resultCell = expanded[resultColumn] ?? "";
        const result = plain(resultCell);
        if (
          !/\{\{\s*(?:won|yes|winner|gold)\b/i.test(resultCell) &&
          !/^(?:win|won|yes|winner|gold)\b/i.test(result)
        )
          continue;
        const yearMatch = /\b(\d{4})\b/.exec(plain(expanded[yearColumn] ?? ""));
        let work = workColumn < 0 ? null : plain(expanded[workColumn] ?? "") || null;
        if (work && normalizedNames.includes(work.toLocaleLowerCase())) work = null;
        const rowCeremony = awardColumn >= 0 ? plain(expanded[awardColumn] ?? "") : ceremony;
        const category = plain(expanded[categoryColumn] ?? "") || null;
        const award = rowCeremony || ceremony || category;
        if (award)
          wins.push({
            award,
            category: rowCeremony ? category : null,
            year: yearMatch ? Number(yearMatch[1]) : null,
            work,
          });
      }
    }
  }
  return wins.length ? wins : null;
};
