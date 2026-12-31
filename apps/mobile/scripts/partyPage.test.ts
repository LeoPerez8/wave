import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const html: string = createRequire(import.meta.url)("./partyPage.cjs")();
const script = html.split("<script>")[1]!.split("</script>")[0]!;

type Listener = (event: { target: Element; preventDefault(): void }) => unknown;

/** The DOM the page uses. It has no `innerHTML`: party data may only go in as text. */
class Element {
  parent: Element | null = null;
  children: Element[] = [];
  className = "";
  value = "";
  hidden = false;
  /** Focused in a way that brings it on screen. */
  scrolledTo = false;
  open = false;
  style: Record<string, string> = {};
  private text = "";
  private readonly attributes = new Map<string, string>();
  private readonly listeners = new Map<string, Listener[]>();
  readonly tag: string;
  private readonly page: { activeElement: Element | null; root: Element | null };
  constructor(tag: string, page: Element["page"]) {
    this.tag = tag;
    this.page = page;
  }
  set innerHTML(_html: string) {
    throw new Error("Party data must be text");
  }
  get textContent(): string {
    return this.text + this.children.map((child) => child.textContent).join("");
  }
  set textContent(text: string) {
    this.replaceChildren();
    this.text = String(text);
  }
  get isConnected(): boolean {
    return this === this.page.root || (this.parent?.isConnected ?? false);
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }
  append(...nodes: Element[]) {
    for (const node of nodes) {
      node.remove();
      node.parent = this;
      this.children.push(node);
    }
  }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter((each) => each !== this);
    this.parent = null;
  }
  replaceChildren(...nodes: Element[]) {
    for (const child of this.children) child.parent = null;
    this.children = [];
    this.text = "";
    this.append(...nodes);
  }
  addEventListener(name: string, listener: Listener) {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
  }
  fire(name: string) {
    const event = { target: this as Element, preventDefault() {} };
    return Promise.all((this.listeners.get(name) ?? []).map((listener) => listener(event)));
  }
  click() {
    this.focus();
    return this.fire("click");
  }
  focus(options?: { preventScroll?: boolean }) {
    this.page.activeElement = this;
    if (!options?.preventScroll) this.scrolledTo = true;
  }
  blur() {
    if (this.page.activeElement === this) this.page.activeElement = null;
  }
  showModal() {
    this.open = true;
  }
  close() {
    this.open = false;
    void this.fire("close");
  }
  get shown(): boolean {
    return !this.hidden && (this.tag !== "dialog" || this.open);
  }
  all(match: (element: Element) => boolean): Element[] {
    if (!this.shown) return [];
    return [...(match(this) ? [this] : []), ...this.children.flatMap((child) => child.all(match))];
  }
}

interface Move {
  element: Element;
  frames: Record<string, unknown>[];
  timing: { duration: number; delay?: number; direction?: string };
  reversed: boolean;
  onfinish?: () => void;
  reverse(): void;
}
const BOXES: Record<string, [left: number, top: number, width: number, height: number]> = {
  row: [16, 300, 358, 68],
  ask: [305, 310, 69, 48],
  plane: [292, 322, 24, 24],
  dock: [10, 760, 370, 58],
};
/** An element of a browser that can move it: where it's laid out, and the moves asked of it. */
class MovingElement extends Element {
  static moves: Move[] = [];
  getBoundingClientRect() {
    const styles = this.className.split(" ");
    const [left, top, width, height] =
      BOXES[["dock", "plane", "ask", "row"].find((name) => styles.includes(name))!]!;
    return { left, top, width, height, right: left + width, bottom: top + height };
  }
  animate(frames: Move["frames"], timing: Move["timing"]): Move {
    const move: Move = {
      element: this,
      frames,
      timing,
      reversed: false,
      reverse() {
        move.reversed = !move.reversed;
      },
    };
    MovingElement.moves.push(move);
    return move;
  }
}

interface Song {
  id: string;
  title: string;
  credit: string;
  album?: string;
  durationMs?: number;
}
const song = (id: string, title: string, credit = "Band", durationMs = 180_000): Song => ({
  id,
  title,
  credit,
  album: "Record",
  durationMs,
});
const many = (count: number, title = "Music") =>
  Array.from({ length: count }, (_, i) => song("s" + i, `${title} ${i}`));

interface Setup {
  language?: string;
  saved?: unknown;
  songs?: Song[];
  yt?: boolean;
  update?: Record<string, unknown>;
  search?: (query: string) => unknown;
  request?: (id: string) => unknown;
  /** A browser that moves things, or one asked not to. */
  motion?: "full" | "reduced";
  /** The songs whose covers the phone won't download now. */
  held?: () => readonly string[];
}

/** The shipped page at a party the test hosts, on the test's own clock. */
const openPage = async ({
  language = "en",
  saved = { id: "guest", name: "" },
  songs = [],
  yt = false,
  update = {},
  search = () => ({ songs: [] }),
  request = () => ({ kind: "partyFull" }),
  motion,
  held = () => [],
}: Setup) => {
  const dom: Element["page"] & Record<string, unknown> = { activeElement: null, root: null };
  const Drawn = motion ? MovingElement : Element;
  MovingElement.moves = [];
  const main = new Drawn("main", dom);
  let visibility = "visible";
  let seen = () => {};
  dom.root = main;
  let now = 1_000_000;
  let timers: { id: number; at: number; run: () => unknown }[] = [];
  let ids = 0;
  let revision = 1;
  let host: Record<string, unknown> = { yt, state: {}, ...update };
  let polls: (() => void)[] = [];
  let online = true;
  let stored = JSON.stringify(saved);
  let end: { target: Element; report: (entries: unknown[]) => void } | null = null;
  const searches: { at: number; query: string }[] = [];
  const covers: string[][] = [];
  const settle = async () => {
    for (let i = 0; i < 3; i++) await new Promise<void>((resolve) => setImmediate(resolve));
  };
  const reply = (answer: unknown) => ({ ok: true, status: 200, json: () => answer });

  runInNewContext(script, {
    document: Object.assign(dom, {
      documentElement: { classList: { toggle() {} } },
      querySelector: () => main,
      createElement: (tag: string) => new Drawn(tag, dom),
      get visibilityState() {
        return visibility;
      },
      addEventListener: (_: string, listener: () => void) => {
        seen = listener;
      },
    }),
    innerHeight: 844,
    navigator: { language },
    matchMedia: (query: string) => ({
      matches: motion === "reduced" && query.includes("reduced-motion"),
    }),
    location: { pathname: "/f/party" },
    localStorage: {
      getItem: () => stored,
      setItem: (_key: string, data: string) => {
        stored = data;
      },
    },
    crypto: { getRandomValues: (bytes: Uint8Array) => bytes },
    Date: { now: () => now },
    AbortSignal,
    // Covers are on screen as soon as they're drawn; the list's end only when the test scrolls.
    IntersectionObserver: class {
      private readonly report: (entries: unknown[]) => void;
      constructor(report: (entries: unknown[]) => void) {
        this.report = report;
      }
      observe(target: Element) {
        if (target.className === "art")
          queueMicrotask(() => this.report([{ target, isIntersecting: true }]));
        else end = { target, report: this.report };
      }
      unobserve(target: Element) {
        if (end?.target === target) end = null;
      }
    },
    setTimeout: (run: () => unknown, ms: number) => {
      timers.push({ id: ++ids, at: now + Math.max(0, ms), run });
      return ids;
    },
    clearTimeout: (id: number) => {
      timers = timers.filter((timer) => timer.id !== id);
    },
    fetch: async (path: string, options: { body?: string }) => {
      if (!online) throw new Error("offline");
      if (path.endsWith("/catalogue")) return reply(songs);
      if (path.includes("/covers?ids=")) {
        const asked = path.split("=")[1]!.split(",");
        covers.push(asked);
        const ready = asked.filter((id) => !held().includes(id));
        return reply({
          covers: Object.fromEntries(ready.map((id) => [id, "JPEG"])),
          later: [],
          held: held(),
        });
      }
      if (path.endsWith("/search")) {
        const { guest, query } = JSON.parse(options.body!);
        assert.equal(guest, JSON.parse(stored).id);
        searches.push({ at: now, query });
        return reply(await search(query));
      }
      if (path.endsWith("/request")) return reply(await request(JSON.parse(options.body!).id));
      if (Number(path.split("since=")[1]) === revision)
        await new Promise<void>((resolve) => polls.push(resolve));
      return reply({ revision, waiting: [], queued: {}, requests: {}, ...host });
    },
  });
  await settle();

  const byClass = (name: string) =>
    main.all((element) => element.className.split(" ").includes(name));
  const page = {
    main,
    searches,
    covers,
    text: () =>
      main
        .all((element) => element.children.length === 0)
        .map((element) => element.textContent)
        .filter(Boolean),
    /** The song rows of the list, or of the open sheet. */
    rows: () => byClass("row").filter((row) => row.tag === "li"),
    titles: () => page.rows().map((row) => row.all((each) => each.tag === "b")[0]!.textContent),
    row: (title: string) =>
      page.rows().find((row) => row.all((each) => each.tag === "b")[0]!.textContent === title)!,
    button: (row: Element) => row.all((each) => each.tag === "button")[0],
    dock: () => byClass("dock")[0],
    sheet: () => main.all((each) => each.tag === "dialog")[0],
    focused: () => dom.activeElement,
    stored: () => JSON.parse(stored),
    field: () => main.all((each) => each.tag === "input")[0]!,
    type: async (query: string) => {
      page.field().value = query;
      await page.field().fire("input");
      await settle();
    },
    enter: async () => {
      await main.all((each) => each.tag === "form")[0]!.fire("submit");
      await page.pass(0);
    },
    scrollToEnd: async () => {
      end?.report([{ target: end.target, isIntersecting: true }]);
      await settle();
    },
    pass: async (ms: number) => {
      const until = now + ms;
      for (;;) {
        const due = timers.filter((timer) => timer.at <= until).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        now = Math.max(now, due.at);
        timers = timers.filter((timer) => timer !== due);
        void due.run();
        await settle();
      }
      now = until;
      await settle();
    },
    /** The party changes, and the page hears of it on its next poll. */
    push: async (next: Record<string, unknown>) => {
      host = { ...host, ...next };
      revision++;
      for (const resolve of polls.splice(0)) resolve();
      await page.pass(4000);
    },
    look: (at: "hidden" | "visible") => {
      visibility = at;
      seen();
    },
    /** The copies moving over the page, by what they are. */
    copies: () => byClass("ghost").map((each) => each.className.replace(/ghost |icon /g, "")),
    land: () => {
      for (const move of MovingElement.moves.splice(0)) move.onfinish?.();
    },
    connect: (on: boolean) => {
      online = on;
    },
    drop: async () => {
      online = false;
      revision++;
      for (const resolve of polls.splice(0)) resolve();
      await page.pass(4000);
    },
  };
  return page;
};

test("Library matches follow each keystroke and party data is shown as text", async () => {
  const page = await openPage({
    language: "pt-BR",
    songs: [song("a", "<b>Song</b>", "Artist"), song("b", "Other")],
    update: {
      state: { playing: { id: "b", title: "Other" }, upNext: [{ id: "a", title: "<i>" }] },
    },
  });
  assert.deepEqual(page.titles(), ["<b>Song</b>", "Other"]);
  assert.ok(page.text().includes("Sugestões"));
  assert.ok(page.text().includes("A seguir: <i>"));
  await page.type("art");
  assert.deepEqual(page.titles(), ["<b>Song</b>"]);
  assert.ok(page.text().includes("Resultados"));
  await page.type("nothing");
  assert.deepEqual(page.titles(), []);
  assert.ok(page.text().includes("Nenhuma música encontrada"));
});

test("scrolling reaches every song and every match", async () => {
  const page = await openPage({ songs: many(100) });
  assert.ok(page.rows().length < 100);
  for (let i = 0; i < 10; i++) await page.scrollToEnd();
  assert.deepEqual(
    page.titles(),
    many(100).map((each) => each.title),
  );
  await page.type("Music");
  for (let i = 0; i < 10; i++) await page.scrollToEnd();
  assert.equal(new Set(page.titles()).size, 100);
});

test("a state update changes the rows in place and keeps the loaded pages", async () => {
  const page = await openPage({ songs: many(100) });
  await page.scrollToEnd();
  const before = page.rows();
  const tiles = before.map((row) => row.children[0]);
  await page.push({
    state: { playing: { id: "s1", title: "Music 1" }, played: { s4: 1_000_000 - 5 * 60_000 } },
    queued: { s2: 105 },
    waiting: ["s3"],
  });
  assert.deepEqual(page.rows(), before);
  assert.deepEqual(
    page.rows().map((row) => row.children[0]),
    tiles,
  );
  assert.ok(page.row("Music 1").textContent.includes("Playing"));
  assert.ok(page.row("Music 2").textContent.includes("In queue · 105th"));
  assert.equal(page.button(page.row("Music 2")), undefined);
  assert.equal(page.button(page.row("Music 3"))!.textContent, "+1");
  assert.equal(page.button(page.row("Music 3"))!.getAttribute("aria-label"), "+1 for Music 3");
  assert.match(page.row("Music 4").textContent, /played 5 min ago/);
  assert.equal(page.button(page.row("Music 0"))!.getAttribute("aria-label"), "Request Music 0");
});

test("online results follow under the Library ones without repeating a song", async () => {
  const page = await openPage({
    yt: true,
    songs: [song("a", "Poker Face", "Lady Gaga"), song("b", "Sina", "Djavan")],
    search: () => ({
      songs: [
        song("y1", "Poker Face (Remastered)", "Lady Gaga"),
        song("y2", "Abracadabra", "Lady Gaga"),
        song("y3", "Abracadabra", "Lady Gaga"),
        song("y4", "Poker Face (Live)", "Lady Gaga", 260_000),
      ],
    }),
  });
  await page.type("lady gaga");
  const [local] = page.rows();
  assert.deepEqual(page.titles(), ["Poker Face"]);
  assert.equal(page.searches.length, 0);
  await page.pass(1000);
  assert.deepEqual(page.titles(), ["Poker Face", "Abracadabra", "Poker Face (Live)"]);
  assert.equal(page.rows()[0], local);
  assert.ok(!page.text().includes("Library"));
  assert.match(page.row("Abracadabra").children[0]!.style["backgroundImage"]!, /JPEG/);
});

test("a search typed too early waits its turn and only the newest query is sent", async () => {
  const page = await openPage({ yt: true, songs: many(3) });
  await page.type("one");
  await page.enter();
  assert.deepEqual(
    page.searches.map((each) => each.query),
    ["one"],
  );
  await page.enter();
  await page.type("two");
  await page.enter();
  await page.type("three");
  await page.enter();
  await page.pass(2000);
  assert.equal(page.searches.length, 1);
  assert.ok(!page.text().some((line) => line.includes("YouTube Music")));
  await page.pass(2000);
  assert.deepEqual(
    page.searches.map((each) => each.query),
    ["one", "three"],
  );
});

test("a guest who never stops typing stays inside the phone's search limits", async () => {
  const page = await openPage({ yt: true, songs: many(3) });
  for (let i = 0; i < 150; i++) {
    await page.type("query " + i);
    await page.enter();
    await page.pass(1000);
  }
  const times = page.searches.map((each) => each.at);
  for (const [i, at] of times.entries()) {
    if (i) assert.ok(at - times[i - 1]! > 3000);
    assert.ok(times.filter((other) => other >= at && other < at + 60_000).length <= 20);
  }
  assert.ok(times.length > 30);
});

test("the answer to an older query is dropped", async () => {
  const answers = new Map<string, (answer: unknown) => void>();
  const page = await openPage({
    yt: true,
    search: (query) => new Promise((resolve) => answers.set(query, resolve)),
  });
  await page.type("old");
  await page.enter();
  await page.type("new");
  await page.pass(4000);
  answers.get("new")!({ songs: [song("n", "New song")] });
  await page.pass(0);
  answers.get("old")!({ songs: [song("o", "Old song")] });
  await page.pass(0);
  assert.deepEqual(page.titles(), ["New song"]);
});

test("an unavailable search keeps the Library matches and says so in one line", async () => {
  let spent = true;
  const page = await openPage({
    yt: true,
    songs: [song("a", "Sina", "Djavan")],
    search: () => (spent ? { unavailable: true } : { songs: [song("y", "Oceano", "Djavan")] }),
  });
  await page.type("djavan");
  await page.pass(1000);
  assert.deepEqual(page.titles(), ["Sina"]);
  assert.equal(page.text().filter((line) => line.includes("YouTube Music")).length, 1);
  spent = false;
  await page.enter();
  await page.pass(4000);
  assert.deepEqual(page.titles(), ["Sina", "Oceano"]);
  assert.ok(!page.text().some((line) => line.includes("YouTube Music")));
});

test("with YouTube Music off the page never searches online nor mentions it", async () => {
  const page = await openPage({
    songs: [song("a", "Sina", "Djavan")],
    search: () => ({ songs: [song("y", "Oceano", "Djavan")] }),
  });
  await page.type("djavan");
  await page.enter();
  await page.pass(5000);
  assert.equal(page.searches.length, 0);
  assert.ok(!page.text().some((line) => line.includes("YouTube")));
  await page.push({ yt: true });
  await page.pass(1000);
  assert.deepEqual(page.titles(), ["Sina", "Oceano"]);
  const [local] = page.rows();
  await page.push({ yt: false });
  assert.deepEqual(page.titles(), ["Sina"]);
  assert.equal(page.rows()[0], local);
});

test("a request shows in the bar, which follows it and opens every request", async () => {
  const page = await openPage({
    songs: [song("a", "Sina", "Djavan"), song("b", "Get Lucky", "Daft Punk"), song("c", "Houdini")],
    request: (id) => ({ request: "r-" + id }),
  });
  assert.equal(page.dock(), undefined);
  await page.button(page.row("Sina"))!.click();
  assert.ok(page.dock()!.textContent.includes("Your requests · 1"));
  assert.ok(page.dock()!.textContent.includes("Sina · waiting"));
  assert.equal(page.focused()!.textContent, "Waiting");
  assert.equal(page.focused()!.scrolledTo, false, "the guest may have scrolled away");
  await page.button(page.row("Get Lucky"))!.click();
  assert.ok(page.text().includes("Wait five seconds between requests."));
  await page.pass(5000);
  await page.button(page.row("Get Lucky"))!.click();
  await page.pass(5000);
  await page.button(page.row("Houdini"))!.click();
  const receipts = {
    "r-a": { status: "queued", position: 4 },
    "r-b": { status: "queued", position: 2 },
    "r-c": { status: "waiting" },
  };
  await page.push({ requests: receipts });
  assert.ok(page.dock()!.textContent.includes("Your requests · 3"));
  assert.ok(page.dock()!.textContent.includes("Get Lucky · in queue · 2nd"));
  assert.equal(page.dock()!.all((each) => each.className === "art").length, 3);

  await page.dock()!.click();
  const sheet = page.sheet()!;
  const listed = () => sheet.all((each) => each.tag === "b").map((each) => each.textContent);
  assert.deepEqual(listed(), ["Get Lucky", "Sina", "Houdini"]);
  assert.ok(sheet.textContent.includes("Daft Punk"));
  await page.push({ requests: { ...receipts, "r-a": { status: "playing" } } });
  assert.deepEqual(listed(), ["Sina", "Get Lucky", "Houdini"]);
  assert.ok(page.dock()!.textContent.includes("Sina · playing"));

  await sheet.all((each) => each.getAttribute("aria-label") === "Close")[0]!.click();
  assert.equal(page.sheet(), undefined);
  assert.equal(page.focused(), page.dock());
  await page.dock()!.click();
  await sheet.children[0]!.fire("click");
  assert.equal(page.sheet(), sheet);
  await sheet.click();
  assert.equal(page.sheet(), undefined);
  assert.equal(page.focused(), page.dock());

  const finished = { status: "played" };
  await page.push({ requests: { "r-a": finished, "r-b": finished, "r-c": { status: "missed" } } });
  assert.ok(page.dock()!.textContent.includes("Your requests · 3"));
  assert.equal(page.button(page.row("Sina"))!.textContent, "Request");
});

test("a refused request says why without a bar", async () => {
  const page = await openPage({
    songs: [song("a", "Sina")],
    request: () => ({ kind: "guestLimit", limit: 1 }),
  });
  await page.button(page.row("Sina"))!.click();
  assert.ok(page.text().some((line) => line.startsWith("You have 1 pending request")));
  assert.equal(page.dock(), undefined);
});

test("requests saved by an older page still show, to the end of the party", async () => {
  const page = await openPage({
    saved: {
      id: "guest",
      history: [
        { id: "r1", token: "a", title: "Sina", status: "waiting" },
        { id: "r2", token: "gone", title: "Oceano", status: "played" },
        { id: "r3", title: "Lilás", status: "waiting" },
      ],
    },
    songs: [song("a", "Sina", "Djavan")],
    update: { requests: { r1: { status: "queued", position: 1 } } },
  });
  await page.dock()!.click();
  const sheet = page.sheet()!;
  assert.match(sheet.textContent, /Sina.*Djavan.*In queue · 1st/);
  assert.match(sheet.textContent, /Oceano.*Played/);
  assert.ok(!sheet.textContent.includes("undefined"));
  await page.push({ ended: true, requests: { r1: { status: "played" } } });
  assert.ok(page.text().includes("The party has ended"));
  assert.ok(page.text().includes("Your requests"));
  assert.deepEqual(page.titles().sort(), ["Lilás", "Oceano", "Sina"]);
  assert.match(page.row("Lilás").textContent, /Declined/);
  assert.equal(page.dock(), undefined);
});

test("losing the connection keeps the search and its results until it returns", async () => {
  const page = await openPage({ songs: [song("a", "Sina"), song("b", "Oceano")] });
  await page.type("sina");
  await page.drop();
  assert.ok(page.text().includes("Party unreachable"));
  assert.equal(page.field().value, "sina");
  assert.deepEqual(page.titles(), ["Sina"]);
  page.connect(true);
  await page.pass(10_000);
  assert.ok(!page.text().includes("Party unreachable"));
  assert.deepEqual(page.titles(), ["Sina"]);
});

test("a new guest joins with a name of their own", async () => {
  const page = await openPage({ saved: null, songs: [song("a", "Sina")] });
  assert.deepEqual(page.titles(), []);
  page.field().value = " Ana ";
  await page.main.all((each) => each.tag === "form")[0]!.fire("submit");
  assert.equal(page.stored().name, "Ana");
  assert.match(page.stored().id, /^[a-f0-9]{32}$/);
  assert.deepEqual(page.titles(), ["Sina"]);
});

test("searching through the catalogue asks for each cover once, inside the allowance", async () => {
  const page = await openPage({ songs: many(70) });
  for (let i = 0; i < 70; i++) await page.type("Music " + i);
  assert.ok(page.covers.length <= 24);
  assert.equal(new Set(page.covers.flat()).size, page.covers.flat().length);
});

test("the playing song shows its cover even when the party doesn't offer it", async () => {
  const page = await openPage({
    songs: [song("a", "Sina")],
    update: { state: { playing: { title: "Oceano", cover: "only-cover" } } },
  });
  const tile = () => {
    const [now] = page.main.all((each) => each.className === "now");
    return now!.all((each) => each.className === "art")[0]!;
  };
  assert.match(tile().style["backgroundImage"]!, /JPEG/);
  assert.ok(page.covers.flat().includes("only-cover"));
  assert.deepEqual(page.titles(), ["Sina"]);
  await page.push({ state: { playing: { title: "Lilás", cover: "next-cover" } } });
  assert.ok(page.covers.flat().includes("next-cover"));
  await page.push({ state: { playing: { id: "a", title: "Sina" } } });
  assert.match(tile().style["backgroundImage"]!, /JPEG/);
  assert.equal(page.covers.flat().filter((id) => id === "a").length, 1);
});

test("covers held by the owner's mobile data choice load once the state allows them", async () => {
  let held = ["yt"];
  const page = await openPage({
    update: { state: { playing: { title: "Oceano", cover: "yt" } }, covers: false },
    held: () => held,
  });
  await page.push({ waiting: ["x"] });
  assert.deepEqual(page.covers, [["yt"]]);
  held = [];
  await page.push({ covers: true });
  await page.push({ waiting: [] });
  assert.deepEqual(page.covers, [["yt"], ["yt"]]);
});

const accepts = (id: string) => ({ request: "r-" + id });
const queuedAt = (position: number) => ({ status: "queued", position });
const plane = (row: Element) =>
  row.children.find((each) => each.className === "icon plane" && each.shown);

test("Request folds into a plane that waits, and flies to the requests when accepted", async () => {
  const page = await openPage({
    songs: [song("a", "Sina")],
    request: accepts,
    motion: "full",
  });
  const row = page.row("Sina");
  await page.button(row)!.click();
  assert.deepEqual(page.copies(), ["pill", "plane"]);
  assert.match(row.textContent, /Waiting/);
  assert.equal(page.focused()!.textContent, "Waiting");
  page.land();
  assert.deepEqual(page.copies(), []);
  assert.ok(plane(row), "it waits beside the text");

  await page.push({ requests: { "r-a": queuedAt(4) } });
  assert.deepEqual(page.copies(), ["sky plane"]);
  assert.equal(plane(row), undefined);
  assert.match(row.textContent, /In queue · 4th/);
  const flight = MovingElement.moves.find((move) => move.element.className.includes("sky"))!;
  assert.match(String(flight.frames.at(-1)!["transform"]), /^translate\(-260px,455px\)/);
  assert.ok(MovingElement.moves.some((move) => move.element === page.dock()));
  page.land();
  assert.deepEqual(page.copies(), []);
});

test("a refusal, or a request that never arrived, unfolds the plane into Request", async () => {
  const page = await openPage({ songs: [song("a", "Sina")], request: accepts, motion: "full" });
  const row = page.row("Sina");
  await page.button(row)!.click();
  page.land();
  await page.push({ requests: { "r-a": { status: "missed" } } });
  assert.deepEqual(page.copies(), ["pill", "plane"]);
  assert.ok(MovingElement.moves.every((move) => move.timing.direction === "reverse"));
  assert.equal(page.button(row)!.textContent, "Request");
  assert.equal(page.focused(), page.button(row), "the focus isn't lost with the text");
  page.land();
  assert.deepEqual(page.copies(), []);

  await page.pass(5000);
  page.connect(false);
  await page.button(row)!.click();
  assert.ok(page.text().includes("Party unreachable"));
  assert.ok(page.button(row));
  assert.ok(
    MovingElement.moves.filter((move) => move.reversed).length === 2,
    "the fold goes back the way it came",
  );
  page.land();
  assert.deepEqual(page.copies(), []);
});

test("several requests each keep their own plane", async () => {
  const page = await openPage({
    songs: [song("a", "Sina"), song("b", "Oceano")],
    request: accepts,
    motion: "full",
  });
  await page.button(page.row("Sina"))!.click();
  await page.pass(5000);
  await page.button(page.row("Oceano"))!.click();
  page.land();
  await page.push({ requests: { "r-a": queuedAt(1), "r-b": { status: "waiting" } } });
  assert.deepEqual(page.copies(), ["sky plane"]);
  assert.ok(plane(page.row("Oceano")), "the other still waits");
  await page.push({ requests: { "r-a": queuedAt(1), "r-b": queuedAt(2) } });
  assert.deepEqual(page.copies(), ["sky plane", "sky plane"]);
});

test("an answer from while the page was away is just there", async () => {
  const page = await openPage({ songs: many(3), request: accepts, motion: "full" });
  const [first, second, third] = page.rows() as [Element, Element, Element];
  await page.button(first)!.click();
  await page.pass(5000);
  await page.button(second)!.click();
  await page.pass(5000);
  await page.button(third)!.click();
  page.land();
  page.look("hidden");
  const requests: Record<string, unknown> = { "r-s0": queuedAt(1) };
  await page.push({ requests });
  assert.deepEqual(page.copies(), []);
  assert.match(first.textContent, /In queue · 1st/);
  // A sleeping page only hears of it once it's back.
  page.look("visible");
  await page.push({ requests: { ...requests, "r-s1": queuedAt(2) } });
  assert.deepEqual(page.copies(), []);
  assert.match(second.textContent, /In queue · 2nd/);
  await page.pass(5000);
  await page.push({ requests: { ...requests, "r-s1": queuedAt(2), "r-s2": queuedAt(3) } });
  assert.deepEqual(page.copies(), ["sky plane"]);
});

test("with reduced motion every state is just there, in words too", async () => {
  const page = await openPage({ songs: [song("a", "Sina")], request: accepts, motion: "reduced" });
  const row = page.row("Sina");
  await page.button(row)!.click();
  assert.match(row.textContent, /Waiting/);
  await page.push({ requests: { "r-a": queuedAt(2) } });
  assert.equal(MovingElement.moves.length, 0);
  assert.match(row.textContent, /In queue · 2nd/);
  const said = page.main
    .all((each) => each.getAttribute("role") === "status")
    .map((each) => each.textContent);
  assert.ok(said.includes("Sina · In queue · 2nd"));
});
