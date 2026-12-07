import assert from "node:assert/strict";
import { test } from "node:test";

// A new selection or content object on each Home render would redraw every section,
// memoized or not (#1423); `useHomeSelection.test.ts` keeps the selection stable.
test("Home's sections are memoized, so the stable selection and content reach them unchanged", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("../home/HomeSection.tsx", import.meta.url), "utf8");
  // Its comparator (#1440) skips a render while the selection and the section's slice of
  // Home keep their identity (`sameHomeSection`).
  assert.match(source, /export const HomeSection = memo\(\s*HomeSectionShown,/);
  assert.match(source, /before\.selection === after\.selection/);
  assert.match(source, /sameHomeSection\(after\.id, before\.home, after\.home\)/);
  const content = readFileSync(new URL("../home/homeContent.ts", import.meta.url), "utf8");
  assert.match(content, /useMemo\(\(\) => \(cold === undefined \? read/);
});
