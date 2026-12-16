// Measures `GET /v1/notes` against a history of N releases (#2335): the first ask in a fresh
// process, with the platform warmed but the service's code cold, as a new isolate meets it, then
// the median of the next 30. Each ask runs in a process of its own, 7 times, and prints the median.
//
//   node scripts/notes-cpu.ts [releases]     from apps/updates; default 224, ti's count in Dec 2026
//
// Wall time on a machine at rest stands in for CPU time: everything runs in memory, in one thread.
// R2 hands a whole object over as a stream without JS work, so the timing stops before the body
// is read. Compare runs on the same machine; Cloudflare's numbers come from `wrangler tail`.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const [releasesArg = "224", ask] = process.argv.slice(2);
const releases = Number(releasesArg);

// Notes as long as a release's today: a few lines in each language.
const line = (index: number, word: string) =>
  `${word} ${index}: a change people notice, said in one plain line`;
const versionAt = (index: number) => `${1 + Math.floor(index / 100)}.${index % 100}.0-ti`;

const ASKS = {
  "Version History": "/v1/notes?channel=ti&from=0.0.0",
  "What's New, one release": "",
  "What's New, the whole window": "",
};

if (ask === undefined) {
  for (const name of Object.keys(ASKS)) {
    const runs = Array.from({ length: 7 }, () =>
      JSON.parse(
        execFileSync(process.execPath, [fileURLToPath(import.meta.url), releasesArg, name], {
          encoding: "utf8",
          windowsHide: true,
        }),
      ),
    );
    const median = (key: "cold" | "warm") =>
      runs
        .map((run) => run[key] as number)
        .toSorted((a, b) => a - b)[3]!
        .toFixed(2);
    console.log(
      `${name}, ${releases} releases: cold ${median("cold")} ms, warm ${median("warm")} ms`,
    );
  }
} else {
  const { publishNotesAnswer } = await import("../src/publish.ts");
  const { createUpdateService } = await import("../src/service.ts");
  const { memoryStorage } = await import("../src/testing.ts");
  const { notesAnswerKey } = await import("../src/layout.ts");

  const history = Array.from({ length: releases }, (_, index) => ({
    version: versionAt(index),
    date: "2026-11-01T09:30:00.000Z",
    notes: {
      en: { new: [line(index, "New")], fixes: [line(index, "Fix"), line(index, "Fix")] },
      "pt-BR": { new: [line(index, "Novo")], fixes: [line(index, "Correção")] },
    },
  }));
  const storage = memoryStorage();
  await storage.put("notes/ti.json", JSON.stringify(history), "application/json");
  await publishNotesAnswer({ channel: "ti", ...storage });
  const whole = (await storage.get(notesAnswerKey("ti")))!;
  const answer = new Blob([await whole.text()]);
  const service = createUpdateService({
    // As R2 does, a whole object comes as a stream, with no copy made in JS.
    get: async (key, options) =>
      options ? storage.get(key, options) : { ...whole, body: answer.stream() },
  });

  const newest = versionAt(releases - 1);
  const path =
    ask === "Version History"
      ? ASKS["Version History"]
      : `/v1/notes?channel=ti&from=${ask === "What's New, one release" ? versionAt(releases - 2) : "0.0.1"}&to=${newest}`;
  const run = async () => {
    const started = performance.now();
    const response = await service.fetch(new Request(`https://w${path}`));
    const took = performance.now() - started;
    await response.text();
    return took;
  };

  // The platform as workerd has it, native: requests, streams, JSON, on paths not the service's.
  for (let index = 0; index < 3; index += 1) {
    const request = new Request("https://w/x?a=1", { headers: { a: "b" } });
    new URL(request.url).searchParams.get("a");
    await new Response(new Blob([new Uint8Array(10)]).stream()).text();
    await new Response("x", { headers: { a: "b" } }).text();
    JSON.parse(JSON.stringify({ a: [{ b: "c" }] }));
    "a\nb".split("\n");
  }
  const cold = await run();
  const warm: number[] = [];
  for (let index = 0; index < 30; index += 1) warm.push(await run());
  console.log(JSON.stringify({ cold, warm: warm.toSorted((a, b) => a - b)[15] }));
}
