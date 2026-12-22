import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const page: string = createRequire(import.meta.url)("./partyPage.cjs")();

class Element {
  children: Element[] = [];
  textContent = "";
  value = "";
  listeners = new Map<string, () => void>();
  isConnected = true;
  style: Record<string, string> = {};
  setAttribute() {}
  append(...nodes: Element[]) {
    this.children.push(...nodes);
  }
  replaceChildren(...nodes: Element[]) {
    this.children = nodes;
  }
  addEventListener(name: string, listener: () => void) {
    this.listeners.set(name, listener);
  }
  words(): string[] {
    return [this.textContent, ...this.children.flatMap((child) => child.words())];
  }
}

/** Every watched row is on screen, reported after the draw as a browser does. */
class IntersectionObserver {
  private readonly report: (entries: { target: Element; isIntersecting: boolean }[]) => void;
  constructor(report: IntersectionObserver["report"]) {
    this.report = report;
  }
  observe(target: Element) {
    queueMicrotask(() => this.report([{ target, isIntersecting: true }]));
  }
  unobserve() {}
}

test("the bundled guest page searches locally and keeps the query through connection loss", async () => {
  const main = new Element();
  const calls: string[] = [];
  let status = "live";
  const answerPost = { request: "r1" };
  let stored = "";
  let now = 120000;
  const covers: string[][] = [];
  let next!: () => Promise<void>;
  let delay = 0;
  runInNewContext(page.split("<script>")[1]!.split("</script>")[0]!, {
    document: {
      documentElement: { classList: { toggle() {} } },
      querySelector: () => main,
      createElement: () => new Element(),
    },
    navigator: { language: "pt-BR" },
    matchMedia: () => ({ matches: false }),
    location: { pathname: "/f/party" },
    localStorage: {
      setItem: (_key: string, data: string) => {
        stored = data;
      },
      getItem: () => '{"id":"guest"}',
    },
    Date: { now: () => now },
    AbortSignal,
    IntersectionObserver,
    clearTimeout() {},
    setTimeout: (fn: typeof next, ms: number) => {
      next = fn;
      delay = ms;
    },
    fetch: async (path: string, options: { body?: string; headers?: Record<string, string> }) => {
      if (path.endsWith("/request")) {
        assert.deepEqual(JSON.parse(options.body!), { id: "b", guest: "guest" });
        return { ok: true, json: () => answerPost };
      }
      if (path.includes("/state?")) assert.equal(options.headers?.["X-Wave-Guest"], "guest");
      if (path.includes("/covers?ids=")) {
        const ids = path.split("=")[1]!.split(",");
        covers.push(ids);
        return {
          ok: true,
          json: () => ({ covers: Object.fromEntries(ids.map((id) => [id, "JPEG"])), later: [] }),
        };
      }
      calls.push(path);
      if (status === "offline") throw new Error();
      const answer = path.endsWith("/catalogue")
        ? [
            { id: "a", title: "<song>", credit: "Artist", album: "Album" },
            { id: "b", title: "Other", credit: "Band", album: "Record" },
            ...Array.from({ length: 70 }, (_, i) => ({
              id: "song" + i,
              title: "Music " + i,
              credit: "Band",
              album: "Record",
            })),
          ]
        : status === "ended"
          ? { ended: true, requests: { r1: { status: "queued", position: 1 } } }
          : {
              revision:
                status === "failed" ? 3 : status === "advanced" ? 4 : status === "approved" ? 2 : 1,
              waiting: status === "live" ? ["b"] : [],
              queued: { a: 1, song69: 105 },
              requests: {
                r1:
                  status === "failed" || status === "advanced"
                    ? { status: "missed" }
                    : status === "approved"
                      ? { status: "queued", position: 3, token: "b" }
                      : { status: "waiting", token: "b" },
              },
              state: {
                playing:
                  status === "advanced"
                    ? { id: "a", title: "<song>" }
                    : status === "approved"
                      ? { id: "b", title: "Other" }
                      : null,
                played: status === "failed" || status === "advanced" ? {} : { b: 60000 },
                upNext: [{ id: "a", title: "<song>" }],
              },
            };
      return { ok: true, json: () => answer };
    },
  });
  await new Promise<void>((resolve) => setImmediate(resolve));
  const search = main.children[2]!;
  assert.ok(main.words().some((word) => word.includes("1 min")));
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(
    covers.map((ids) => ids.length),
    [24, 16],
  );
  for (let i = 0; i < 70; i++) {
    search.value = "Music " + i;
    search.listeners.get("input")!();
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  assert.ok(covers.length <= 24);
  assert.equal(new Set(covers.flat()).size, covers.flat().length);
  assert.ok(main.words().some((word) => word.startsWith("Na fila") && word.includes("105")));
  search.value = "art";
  search.listeners.get("input")!();
  assert.ok(main.words().includes("<song>"));
  assert.ok(!main.words().includes("Other"));
  assert.ok(main.words().some((word) => word.startsWith("Na fila")));
  assert.deepEqual(calls, ["/f/party/state?since=-1", "/f/party/catalogue"]);
  const art = main.children[3]!.children[1]!.children[0]!;
  assert.equal(art.style["backgroundImage"], 'url("data:image/jpeg;base64,JPEG")');
  search.value = "Other";
  search.listeners.get("input")!();
  now += 60000;
  await next();
  assert.ok(main.words().some((word) => word.includes("2 min")));
  const vote = main.children[3]!.children[1]!.children.at(-1)!;
  assert.equal(vote.textContent, "+1");
  await vote.listeners.get("click")!();
  assert.ok(main.words().includes("Aguardando"));
  assert.ok(stored.includes("r1"));
  status = "approved";
  await next();
  assert.ok(main.words().some((word) => word.startsWith("Na fila") && word.includes("3")));
  assert.ok(
    main.children[3]!.words().some((word) => word.startsWith("Na fila") && word.includes("3")),
  );
  for (const step of ["failed", "advanced"]) {
    status = step;
    await next();
    const list = main.children[3]!.words();
    assert.ok(list.includes("Pedir"));
    assert.ok(!list.includes("Tocando"));
    assert.ok(!list.some((word) => word.includes("min")));
    assert.ok(main.children[4]!.words().includes("Não entrou"));
  }
  status = "offline";
  await next();
  assert.equal(delay, 10000);
  assert.equal(search.value, "Other");
  status = "ended";
  await next();
  assert.ok(main.words().includes("A festa acabou"));
  assert.ok(main.words().includes("Other"));
  assert.ok(main.words().some((word) => word.startsWith("Na fila") && word.includes("1")));
});

test("the online tab follows consent, searches on submit and leaves Library usable after quota", async () => {
  const main = new Element();
  let next!: () => Promise<void>;
  let enabled = false;
  let rev = 0;
  const searches: string[] = [];
  let now = 10000;
  runInNewContext(page.split("<script>")[1]!.split("</script>")[0]!, {
    document: {
      documentElement: { classList: { toggle() {} } },
      querySelector: () => main,
      createElement: () => new Element(),
    },
    navigator: { language: "en" },
    matchMedia: () => ({ matches: false }),
    location: { pathname: "/f/party" },
    localStorage: { getItem: () => '{"id":"guest"}' },
    Date: { now: () => now },
    AbortSignal,
    IntersectionObserver,
    clearTimeout() {},
    setTimeout: (fn: typeof next) => {
      next = fn;
    },
    fetch: async (path: string, options: { body?: string }) => {
      const reply = (answer: unknown) => ({ ok: true, json: () => answer });
      if (path.endsWith("/search")) {
        const body = JSON.parse(options.body!);
        assert.equal(body.guest, "guest");
        searches.push(body.query);
        return reply(
          searches.length === 1
            ? { songs: [{ id: "token", title: "Online song", credit: "Band" }] }
            : { unavailable: true },
        );
      }
      if (path.includes("/covers?ids=")) {
        const ids = path.split("=")[1]!.split(",");
        return reply({ covers: Object.fromEntries(ids.map((id) => [id, "JPEG"])), later: [] });
      }
      if (path.endsWith("/catalogue"))
        return reply([{ id: "local", title: "Local song", credit: "Band", album: "Album" }]);
      return reply({ revision: ++rev, yt: enabled, waiting: ["token"], state: {} });
    },
  });
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.ok(!main.words().includes("YouTube Music"));
  enabled = true;
  await next();
  const results = main.children[3]!;
  const tabs = () => results.children[0]!.children;
  assert.equal(tabs()[1]?.textContent, "YouTube Music");
  tabs()[1]!.listeners.get("click")!();
  const search = main.children[2]!;
  search.value = "Band";
  search.listeners.get("input")!();
  assert.equal(searches.length, 0);
  await results.children[1]!.listeners.get("click")!();
  assert.deepEqual(searches, ["Band"]);
  assert.ok(main.words().includes("Online song"));
  await new Promise<void>((resolve) => setImmediate(resolve));
  const online = results.children.at(-1)!;
  assert.match(online.children[0]!.style["backgroundImage"]!, /^url\("data:image\/jpeg/);
  assert.ok(main.words().includes("+1"));
  now += 3000;
  await results.children[1]!.listeners.get("click")!();
  assert.ok(main.words().some((word) => word.includes("search unavailable")));
  tabs()[0]!.listeners.get("click")!();
  assert.ok(main.words().includes("Local song"));
  enabled = false;
  await next();
  assert.ok(!main.words().includes("YouTube Music"));
});
