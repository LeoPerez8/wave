import { auditAlternatives, independentPages } from "./profile-coverage.ts";
import { loadDeezer as load } from "./deezer-cache.ts";
const development = load("deezer-check/cache/search");
const verification = independentPages(
  development,
  load("more-sources/cache/api.deezer.com").filter((page) => page.length),
);
for (const pages of [development, verification])
  console.log(
    JSON.stringify({
      pages: pages.length,
      core: auditAlternatives(pages),
      strict: auditAlternatives(pages, true),
    }),
  );
