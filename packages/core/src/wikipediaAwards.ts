/**
 * The artist page's Awards from English Wikipedia (docs/spec.md › Artist page): the wins on the
 * artist's "List of awards and nominations received by …" page. Core finds the page's title on
 * Wikidata, writes the request the phone sends and reads the page's wikitext; the phone only asks.
 */

/** English Wikipedia's public API, asked with no key. */
// not UI text: Wikipedia's API endpoint
export const WIKIPEDIA_API_URL = "https://en.wikipedia.org/w/api.php";

/** One win as Wikipedia writes it, in English. */
export interface WikipediaAwardWin {
  /** The ceremony or award ("Grammy Awards", "Alternative Press Music Awards"). */
  readonly award: string;
  /** The category ("Best Pop Duo/Group Performance"), or null without one. */
  readonly category: string | null;
  /** The year it was won, or null without one. */
  readonly year: number | null;
  /** The work it was for, or null when the cell names the artist or nothing. */
  readonly work: string | null;
}

/** Sends a page title to Wikipedia's API and gives its JSON answer; it fails when none comes. */
export type WikipediaAsk = (title: string) => Promise<unknown>;

/** A YouTube channel id as YouTube Music writes it ("UC…"). */
const CHANNEL_ID = /^[A-Za-z0-9_-]{1,64}$/;
const ITEM_ID = /^Q[1-9][0-9]{0,11}$/;
// not UI text: the start of the awards list's title on English Wikipedia
const LIST_TITLE = "List of awards and nominations received by ";

/**
 * The query for the artist's Wikidata item and the English Wikipedia title of their awards list:
 * its "has list" (P2354) item's article, and the artist's own article to build the title from. The
 * artist is whoever has one of the YouTube channel ids (P2397), or the item once the name found
 * it. An id that isn't one is never sent; null without any left.
 */
export const wikipediaAwardsTitleQuery = (
  by: { readonly channelIds: readonly string[] } | { readonly item: string },
): string | null => {
  let artist: string;
  if ("channelIds" in by) {
    const ids = [...new Set(by.channelIds)].filter((id) => CHANNEL_ID.test(id));
    if (ids.length === 0) return null;
    // not UI text: a SPARQL pattern
    artist = `VALUES ?channel { ${ids.map((id) => `"${id}"`).join(" ")} }\n?item wdt:P2397 ?channel .`;
  } else {
    if (!ITEM_ID.test(by.item)) return null;
    artist = `VALUES ?item { wd:${by.item} }`;
  }
  // not UI text: a SPARQL query
  return `SELECT ?item ?listTitle ?artistTitle WHERE {
${artist}
OPTIONAL { ?item wdt:P2354 ?list . ?listPage schema:about ?list ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?listTitle .
FILTER(STRSTARTS(?listTitle, "${LIST_TITLE}")) }
OPTIONAL { ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?artistTitle }
}`;
};

/** What Wikidata's answer about an artist's awards list says. */
export type WikipediaTitleRead =
  | { readonly status: "found"; readonly title: string }
  /** The artist has no English article. */
  | { readonly status: "none" }
  /** Not a SPARQL answer Wave can read. */
  | { readonly status: "unreadable" };

/**
 * The awards list's title from an answer to `wikipediaAwardsTitleQuery`: the "has list" article,
 * else "List of awards and nominations received by <the artist's article>"; none with neither,
 * unreadable for anything that isn't a SPARQL answer.
 */
export const wikipediaAwardsTitle = (answer: unknown): WikipediaTitleRead => {
  const bindings = (answer as { results?: { bindings?: unknown } } | null)?.results?.bindings;
  if (!Array.isArray(bindings)) return { status: "unreadable" };
  const titleOf = (variable: string): string | undefined => {
    for (const row of bindings) {
      const value = (row as Record<string, { value?: unknown } | undefined> | null)?.[variable]
        ?.value;
      if (typeof value === "string" && value.trim() !== "") return value.trim();
    }
    return undefined;
  };
  const title = titleOf("listTitle") ?? titleOf("artistTitle")?.replace(/^/, LIST_TITLE);
  return title === undefined ? { status: "none" } : { status: "found", title };
};

/** The URL Wikipedia's API is asked at for [title]'s wikitext, redirects followed. */
export const wikipediaAwardsUrl = (title: string): string =>
  `${WIKIPEDIA_API_URL}?${new URLSearchParams({
    action: "parse",
    page: title,
    prop: "wikitext",
    redirects: "1",
    format: "json",
    formatversion: "2",
  }).toString()}`;

/** What Wikipedia's answer about a page says. */
export type WikipediaAwardsRead =
  /** The page's wins, at least one. */
  | { readonly status: "found"; readonly wins: readonly WikipediaAwardWin[] }
  /** No such page, or a page with no win Wave can read. */
  | { readonly status: "none" }
  /** Not an answer from Wikipedia's API. */
  | { readonly status: "unreadable" };

/** Splits [text] at each top-level [separator], outside links, templates and tags. */
const splitTop = (text: string, separator: string): string[] => {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const two = text.slice(i, i + 2);
    if (two === "[[" || two === "{{") {
      depth++;
      i++;
    } else if ((two === "]]" || two === "}}") && depth > 0) {
      depth--;
      i++;
    } else if (depth === 0 && text.startsWith(separator, i)) {
      parts.push(text.slice(start, i));
      start = i + separator.length;
      i += separator.length - 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
};

/** A table cell: its attributes (rowspan, colspan) and its wikitext. */
interface Cell {
  readonly header: boolean;
  readonly rowspan: number;
  readonly colspan: number;
  readonly text: string;
}

const spanOf = (attributes: string, name: string): number => {
  const span = new RegExp(`${name}\\s*=\\s*["']?(\\d+)`, "i").exec(attributes)?.[1];
  return span === undefined ? 1 : Math.max(1, Math.min(200, Number(span)));
};

/** A cell's source ("rowspan=2 | Twenty One Pilots") as its attributes and its text. */
const cellOf = (source: string, header: boolean): Cell => {
  const parts = splitTop(source, "|");
  const attributes = parts.length > 1 && /=/.test(parts[0]!) ? parts[0]! : "";
  const text = attributes === "" ? source : parts.slice(1).join("|");
  return {
    header,
    rowspan: spanOf(attributes, "rowspan"),
    colspan: spanOf(attributes, "colspan"),
    text: text.trim(),
  };
};

/** Templates whose last argument is their text. */
// not UI text: wikitext template names
const KEEP_LAST = /^(?:nowrap|nobr|small|sort|lang|nowrap begin|center|abbr|sup)$/i;

/** [wikitext] as plain text: refs and notes dropped, links and templates read to their text. */
const plain = (wikitext: string): string => {
  let text = wikitext
    .replace(/<ref\b[^>]*\/>/gi, "")
    .replace(/<ref\b[^>]*>[\s\S]*?<\/ref\s*>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<br\s*\/?>/gi, " ");
  // Innermost templates first, until none is left.
  for (let pass = 0; pass < 20 && /\{\{/.test(text); pass++) {
    const next = text.replace(/\{\{([^{}]*)\}\}/g, (_, body: string) => {
      const [name, ...args] = splitTop(body, "|").map((part) => part.trim());
      if (name === "!") return "|";
      if (KEEP_LAST.test(name ?? "")) {
        const positional = args.filter((arg) => !/^\w+\s*=/.test(arg));
        return /^abbr$/i.test(name!) ? (positional[0] ?? "") : (positional.at(-1) ?? "");
      }
      return "";
    });
    if (next === text) break;
    text = next;
  }
  return text
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
    .replace(/\[https?:\/\/\S+\s+([^\]]+)\]/g, "$1")
    .replace(/'{2,}/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&ndash;/gi, "–")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["“](.*)["”]$/, "$1")
    .trim();
};

/** A result cell that says the nomination won. */
// not UI text: wikitext result templates and words
const WON = /\{\{\s*(?:won|win|winner|yes\s*\|\s*won)\s*(?:\||\}\})|^\s*(?:won|winner)\b/i;

/** The columns of a table, by its headers. */
interface Columns {
  readonly ceremony: number;
  readonly year: number;
  readonly work: number;
  readonly category: number;
  readonly result: number;
}

const columnsOf = (headers: readonly string[]): Columns | null => {
  const names = headers.map((header) => plain(header).toLowerCase());
  const find = (pattern: RegExp, except = -1): number =>
    names.findIndex((name, index) => index !== except && pattern.test(name));
  const result = find(/^result|outcome/);
  const year = find(/year|^date/);
  const work = find(/nominee|work|recipient|nominated/);
  let category = find(/category/);
  let ceremony = find(/ceremony|^award|organi[sz]ation|^event/, category);
  if (category < 0) {
    category = ceremony;
    ceremony = -1;
  }
  return result < 0 || category < 0 ? null : { ceremony, year, work, category, result };
};

/** [rows] of cells laid out on a grid, each rowspan and colspan filled in. */
const gridOf = (rows: readonly (readonly Cell[])[]): string[][] => {
  const grid: string[][] = [];
  const carried: { text: string; left: number }[] = [];
  for (const row of rows) {
    const line: string[] = [];
    let column = 0;
    const takeCarried = () => {
      while (carried[column] !== undefined && carried[column]!.left > 0) {
        line[column] = carried[column]!.text;
        carried[column]!.left--;
        column++;
      }
    };
    for (const cell of row) {
      takeCarried();
      for (let span = 0; span < cell.colspan; span++) {
        line[column] = cell.text;
        carried[column] = { text: cell.text, left: cell.rowspan - 1 };
        column++;
      }
    }
    takeCarried();
    grid.push(line);
  }
  return grid;
};

/** One table: its headers and its rows' cells. */
interface Table {
  readonly headers: readonly string[];
  readonly rows: readonly (readonly Cell[])[];
  /** The nearest heading above it. */
  readonly heading: string;
}

/** The columns `{{awards table}}` opens with, before the headers the page adds. */
// not UI text: the template's column headers
const AWARDS_TABLE_HEADERS = ["Year", "Nominee / work", "Award", "Result"];

/** The tables of [wikitext], `{| … |}` and `{{awards table}} … {{end}}` alike. */
const tablesOf = (wikitext: string): Table[] => {
  const tables: Table[] = [];
  let heading = "";
  let open: { headers: string[]; rows: Cell[][]; row: Cell[] | null; heading: string } | null =
    null;
  const close = () => {
    if (open === null) return;
    if (open.row !== null && open.row.length > 0) open.rows.push(open.row);
    tables.push({ headers: open.headers, rows: open.rows, heading: open.heading });
    open = null;
  };
  for (const rawLine of wikitext.split(/\r?\n/)) {
    const line = rawLine.trim();
    const title = /^(={2,6})\s*(.+?)\s*\1$/.exec(line);
    if (title !== null && open === null) {
      heading = plain(title[2]!);
      continue;
    }
    if (open === null) {
      if (line.startsWith("{|")) open = { headers: [], rows: [], row: null, heading };
      // not UI text: the awards table template's name
      else if (/^\{\{\s*awards? table\b/i.test(line))
        open = { headers: [...AWARDS_TABLE_HEADERS], rows: [], row: null, heading };
      continue;
    }
    const table = open as { headers: string[]; rows: Cell[][]; row: Cell[] | null };
    if (line.startsWith("|}") || /^\{\{\s*end\s*\}\}/i.test(line)) {
      close();
      continue;
    }
    if (line.startsWith("|+")) continue;
    if (line.startsWith("|-")) {
      if (table.row !== null && table.row.length > 0) table.rows.push(table.row);
      table.row = [];
      continue;
    }
    const header = line.startsWith("!");
    if (header || line.startsWith("|")) {
      const cells = splitTop(line.slice(1), header ? "!!" : "||").flatMap((part) =>
        header ? splitTop(part, "||") : [part],
      );
      // A header row before any data row names the columns; a row header is a cell.
      if (header && table.rows.length === 0 && (table.row === null || table.row.length === 0)) {
        if (/scope\s*=\s*"?row/i.test(line)) {
          table.row = cells.map((cell) => cellOf(cell, true));
        } else {
          table.headers.push(...cells.map((cell) => cellOf(cell, true).text));
        }
        continue;
      }
      table.row = [...(table.row ?? []), ...cells.map((cell) => cellOf(cell, header))];
      continue;
    }
    // A line that goes on the last cell (a ref or a list over several lines).
    const last = table.row?.at(-1);
    if (table.row !== null && last !== undefined)
      table.row[table.row.length - 1] = { ...last, text: `${last.text}\n${line}` };
  }
  close();
  return tables;
};

/** [name] for comparing: lower case, "the" and punctuation dropped. */
const sameName = (name: string): string =>
  name
    .toLowerCase()
    .replace(/^the\s+/, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * What an answer to `wikipediaAwardsUrl` says, for the artist [names]: the wins its tables hold
 * (a row whose result is a win; nominations left out), found for no page, a page with no win Wave
 * can read, or unreadable for an answer that isn't Wikipedia's. A work naming the artist is none.
 */
export const wikipediaAwardWins = (
  answer: unknown,
  names: readonly string[],
): WikipediaAwardsRead => {
  if (typeof answer !== "object" || answer === null) return { status: "unreadable" };
  const error = (answer as { error?: { code?: unknown } }).error;
  // not UI text: Wikipedia's error code for a page that doesn't exist
  if (error !== undefined)
    return error?.code === "missingtitle" ? { status: "none" } : { status: "unreadable" };
  const wikitext = (answer as { parse?: { wikitext?: unknown } }).parse?.wikitext;
  if (typeof wikitext !== "string") return { status: "unreadable" };
  const artist = new Set(names.map(sameName).filter((name) => name !== ""));
  const wins: WikipediaAwardWin[] = [];
  for (const table of tablesOf(wikitext)) {
    const columns = columnsOf(table.headers);
    if (columns === null) continue;
    for (const row of gridOf(table.rows)) {
      if (!WON.test(row[columns.result] ?? "")) continue;
      const read = (column: number): string | null =>
        column < 0 ? null : plain(row[column] ?? "") || null;
      const ceremony = read(columns.ceremony) ?? (table.heading || null);
      const category = read(columns.category);
      const award = ceremony ?? category;
      if (award === null) continue;
      const work = read(columns.work);
      const year = /\b(1[89]\d\d|20\d\d)\b/.exec(read(columns.year) ?? "")?.[1];
      wins.push({
        award,
        category: ceremony === null || category === award ? null : category,
        year: year === undefined ? null : Number(year),
        work: work === null || artist.has(sameName(work)) ? null : work,
      });
    }
  }
  return wins.length === 0 ? { status: "none" } : { status: "found", wins };
};
