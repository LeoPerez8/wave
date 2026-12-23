import assert from "node:assert/strict";
import { test } from "node:test";
import { leadNameFits, leadTitle } from "./index.ts";

test("a guest or version note leaves the name's line", () => {
  assert.deepEqual(leadTitle("King For A Day (feat. Kellin Quinn)"), {
    name: "King For A Day",
    note: "feat. Kellin Quinn",
  });
  assert.deepEqual(leadTitle("Tropicana (Ao Vivo)"), { name: "Tropicana", note: "Ao Vivo" });
  assert.deepEqual(leadTitle("Oceano - Ao Vivo"), { name: "Oceano", note: "Ao Vivo" });
});

test("of several notes the version comes first, then the guests", () => {
  assert.deepEqual(
    leadTitle("Flower In A Hurricane [from GTAVI] (feat. King Gizzard & the Lizard Wizard)"),
    {
      name: "Flower In A Hurricane",
      note: "feat. King Gizzard & the Lizard Wizard · from GTAVI",
    },
  );
  assert.equal(leadTitle("Song (feat. SZA) [Live]").note, "Live · feat. SZA");
});

test("a title with no closing note, or nothing else, stays whole", () => {
  for (const title of [
    "The Adventures of Rain Dance Maggie",
    "(I Can't Get No) Satisfaction",
    "Live and Let Die",
    "Part 1 - The Journey",
    "(Live)",
    "",
  ])
    assert.deepEqual(leadTitle(title), { name: title, note: null });
});

test("whether a name fits follows its letters, the width and the font's size", () => {
  assert.equal(leadNameFits("Flower In A Hurricane", 224, 20), true);
  assert.equal(leadNameFits("The Adventures of Rain Dance Maggie", 224, 20), false);
  assert.equal(leadNameFits("Flower In A Hurricane", 224, 26), false);
  assert.equal(leadNameFits("일곱 번째 감각", 100, 20), false);
  assert.equal(leadNameFits("Déjà Vu", 80, 20), leadNameFits("Deja Vu", 80, 20));
});
