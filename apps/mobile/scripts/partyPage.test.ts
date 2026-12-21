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

test("the bundled guest page searches locally and keeps the query through connection loss", async () => {
  const main = new Element();
  const calls: string[] = [];
  let status = "live";
  let now = 120000;
  const covers: string[] = [];
  class ImageElement extends Element {
    set src(url: string) {
      covers.push(url);
    }
  }
  let next!: () => Promise<void>;
  let delay = 0;
  runInNewContext(page.split("<script>")[1]!.split("</script>")[0]!, {
    document: {
      documentElement: { classList: { toggle() {} } },
      querySelector: () => main,
      createElement: (tag: string) => (tag === "img" ? new ImageElement() : new Element()),
    },
    navigator: { language: "pt-BR" },
    matchMedia: () => ({ matches: false }),
    location: { pathname: "/f/party" },
    localStorage: { getItem: () => '{"id":"guest"}' },
    Date: { now: () => now },
    AbortSignal,
    setTimeout: (fn: typeof next, ms: number) => {
      next = fn;
      delay = ms;
    },
    fetch: async (path: string) => {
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
          ? { ended: true }
          : {
              revision: 1,
              state: { played: { b: 60000 }, upNext: [{ id: "a", title: "<song>" }] },
            };
      return { ok: true, json: () => answer };
    },
  });
  await new Promise<void>((resolve) => setImmediate(resolve));
  const search = main.children[2]!;
  assert.ok(main.words().some((word) => word.includes("1 min")));
  for (let i = 0; i < 70; i++) {
    search.value = "Music " + i;
    search.listeners.get("input")!();
  }
  assert.ok(covers.length <= 36);
  search.value = "art";
  search.listeners.get("input")!();
  assert.ok(main.words().includes("<song>"));
  assert.ok(!main.words().includes("Other"));
  assert.ok(main.words().some((word) => word.startsWith("Na fila")));
  assert.deepEqual(calls, ["/f/party/state?since=-1", "/f/party/catalogue"]);
  assert.equal(covers.filter((url) => url.endsWith("/a")).length, 1);
  search.value = "Other";
  search.listeners.get("input")!();
  now += 60000;
  await next();
  assert.ok(main.words().some((word) => word.includes("2 min")));
  status = "offline";
  await next();
  assert.equal(delay, 10000);
  assert.equal(search.value, "Other");
  status = "ended";
  await next();
  assert.ok(main.words().includes("A festa acabou"));
});
