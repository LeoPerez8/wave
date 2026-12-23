import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  alphabetIndex,
  dateSpineEntries,
  sortKey,
  spineEntries,
  spineKind,
  spineLabel,
  spineLayout,
  spineName,
  spinePlacement,
  spineSection,
  spineSlotAt,
  spineStep,
} from "./index.ts";

const ROOMY = { space: 1000, slotHeight: 16, labelHeight: 14 };

const entriesOf = (names: readonly string[]) => alphabetIndex(names.map(sortKey));

/** `count` sort keys cycling through `letters`. */
const names = (count: number, letters: string) =>
  Array.from({ length: count }, (_, i) => sortKey(`${letters[i % letters.length]!}x ${i}`));

describe("spineEntries", () => {
  test("a long list gets a spine with each of its letters", () => {
    const entries = spineEntries(names(24, "ABC"));
    assert.deepEqual(
      entries.map((entry) => entry.letter),
      ["A", "B", "C"],
    );
  });

  test("a list short enough to fit in a couple of screens goes without", () => {
    assert.deepEqual(spineEntries(names(23, "ABC")), []);
  });

  test("a list filed under a single letter goes without", () => {
    assert.deepEqual(spineEntries(names(40, "A")), []);
  });
});

describe("spineLayout", () => {
  test("every letter has a fixed place, A to Z then #, whatever the list holds", () => {
    const layout = spineLayout(entriesOf(["ABBA", "Coldplay", "2Pac"]), ROOMY);
    assert.equal(layout.slots.map((slot) => slot.letter).join(""), "ABCDEFGHIJKLMNOPQRSTUVWXYZ#");
  });

  test("a letter the list has jumps to its first row; a missing one to the next letter it has", () => {
    // A: 0–1, C: 2, M: 3, #: 4
    const layout = spineLayout(entriesOf(["ABBA", "Air", "Coldplay", "Muse", "2Pac"]), ROOMY);
    const target = (letter: string) => layout.slots.find((slot) => slot.letter === letter)?.target;
    assert.deepEqual(target("A"), { letter: "A", index: 0 });
    assert.deepEqual(target("B"), { letter: "C", index: 2 });
    assert.deepEqual(target("C"), { letter: "C", index: 2 });
    assert.deepEqual(target("D"), { letter: "M", index: 3 });
    assert.deepEqual(target("Z"), { letter: "#", index: 4 });
    assert.deepEqual(target("#"), { letter: "#", index: 4 });
  });

  test("missing letters after the list's last letter jump to that last letter", () => {
    const layout = spineLayout(entriesOf(["ABBA", "Coldplay", "Muse"]), ROOMY);
    const target = (letter: string) => layout.slots.find((slot) => slot.letter === letter)?.target;
    assert.deepEqual(target("N"), { letter: "M", index: 2 });
    assert.deepEqual(target("#"), { letter: "M", index: 2 });
  });

  test("a list sorted Z to A gets the spine the same way up as the list: # first, then Z to A", () => {
    // Descending order files "#" names first.
    const layout = spineLayout(alphabetIndex(["~2pac", "muse", "coldplay", "abba"]), ROOMY);
    assert.equal(layout.slots.map((slot) => slot.letter).join(""), "#ZYXWVUTSRQPONMLKJIHGFEDCBA");
    const target = (letter: string) => layout.slots.find((slot) => slot.letter === letter)?.target;
    assert.deepEqual(target("Z"), { letter: "M", index: 1 });
    assert.deepEqual(target("D"), { letter: "C", index: 2 });
    assert.deepEqual(target("B"), { letter: "A", index: 3 });
  });

  test("with room, each place takes its full height and the list's letters are drawn; missing ones are dots", () => {
    const layout = spineLayout(entriesOf(["ABBA", "Coldplay", "2Pac"]), ROOMY);
    assert.equal(layout.slotHeight, 16);
    assert.equal(layout.height, 27 * 16);
    const drawn = layout.slots.filter((slot) => slot.label).map((slot) => slot.letter);
    assert.deepEqual(drawn, ["A", "C", "#"]);
  });

  test("short of room, places shrink to fit and only every other place is drawn", () => {
    const entries = entriesOf([..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map((letter) => `${letter}x`));
    const layout = spineLayout(entries, { space: 270, slotHeight: 16, labelHeight: 14 });
    assert.equal(layout.slotHeight, 10);
    assert.equal(layout.height, 270);
    const drawn = layout.slots.filter((slot) => slot.label).map((slot) => slot.letter);
    assert.equal(drawn.join(""), "ACEGIKMOQSUWY");
  });

  test("with even less room, the drawn letters thin out further", () => {
    const entries = entriesOf([..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map((letter) => `${letter}x`));
    const layout = spineLayout(entries, { space: 162, slotHeight: 16, labelHeight: 14 });
    assert.equal(layout.slotHeight, 6);
    const drawn = layout.slots.filter((slot) => slot.label).map((slot) => slot.letter);
    // Three 6dp places make room for one 14dp letter.
    assert.equal(drawn.join(""), "ADGJMPSVY");
  });
});

describe("spinePlacement", () => {
  const entries = entriesOf(["ABBA", "Coldplay", "Muse", "2Pac"]);
  const placed = (space: number, head: number) =>
    spinePlacement(entries, { space, padding: 16, head, slotHeight: 16, labelHeight: 14 });

  test("the spine starts right under the list's head, so it never covers the sort button", () => {
    assert.equal(placed(1000, 200).top, 200);
  });

  test("it sits at the same height whatever the chrome under the list", () => {
    // A tab's list ends over the tab bar; Library's runs further down.
    const tab = placed(700, 200);
    const pushed = placed(780, 200);
    assert.equal(tab.top, pushed.top);
    assert.deepEqual(tab.layout, pushed.layout, "every place at full size in both");
  });

  test("with too little room under the head, its places thin to fit", () => {
    const { layout } = placed(600, 200);
    assert.equal(layout.slotHeight, (600 - 200 - 16) / 27);
  });
});

describe("spineSlotAt", () => {
  const layout = spineLayout(entriesOf(["ABBA", "Coldplay", "Muse", "2Pac"]), ROOMY);
  const letterAtY = (y: number) => spineSlotAt(layout, y)?.letter;

  test("a finger is on the place under it, measured from the spine's top", () => {
    assert.equal(letterAtY(0), "A");
    assert.equal(letterAtY(15.9), "A");
    assert.equal(letterAtY(16), "B");
    assert.equal(letterAtY(2 * 16 + 8), "C");
    assert.equal(letterAtY(26 * 16 + 1), "#");
  });

  test("a finger above or below the spine stays on its first or last place", () => {
    assert.equal(letterAtY(-40), "A");
    assert.equal(letterAtY(27 * 16), "#");
    assert.equal(letterAtY(5000), "#");
  });

  test("a spine without places has nothing under the finger", () => {
    assert.equal(spineSlotAt(spineLayout([], ROOMY), 10), undefined);
  });
});

describe("spineSection", () => {
  // A: 0–1, C: 2–4, M: 5
  const entries = entriesOf(["ABBA", "Air", "Coldplay", "Cream", "Cure", "Muse"]);

  test("a row belongs to the letter it is filed under", () => {
    assert.deepEqual(spineSection(entries, 0), { letter: "A", index: 0 });
    assert.deepEqual(spineSection(entries, 1), { letter: "A", index: 0 });
    assert.deepEqual(spineSection(entries, 4), { letter: "C", index: 2 });
    assert.deepEqual(spineSection(entries, 5), { letter: "M", index: 5 });
  });

  test("a list without letters has no sections", () => {
    assert.equal(spineSection([], 3), undefined);
  });
});

describe("spineStep", () => {
  const entries = entriesOf(["ABBA", "Air", "Coldplay", "Cream", "Cure", "Muse"]);

  test("stepping forward goes to the next letter after the section on screen", () => {
    assert.deepEqual(spineStep(entries, 0, 1), { letter: "C", index: 2 });
    assert.deepEqual(spineStep(entries, 3, 1), { letter: "M", index: 5 });
  });

  test("stepping back goes to the letter before the section on screen", () => {
    assert.deepEqual(spineStep(entries, 5, -1), { letter: "C", index: 2 });
    assert.deepEqual(spineStep(entries, 3, -1), { letter: "A", index: 0 });
  });

  test("stepping past either end stays on the first or last letter", () => {
    assert.deepEqual(spineStep(entries, 1, -1), { letter: "A", index: 0 });
    assert.deepEqual(spineStep(entries, 5, 1), { letter: "M", index: 5 });
  });

  test("a list without letters has nowhere to step", () => {
    assert.equal(spineStep([], 0, 1), undefined);
  });
});

describe("alphabet steps in a two-column album grid", () => {
  const letters = [
    { letter: "A", index: 0 },
    { letter: "B", index: 0 },
    { letter: "C", index: 1 },
    { letter: "D", index: 1 },
    { letter: "E", index: 2 },
  ];

  test("every earlier letter is reachable when two letters start on one row", () => {
    const previous = spineStep(letters, 1, -1, "C");
    assert.deepEqual(previous, { letter: "B", index: 0 });
    assert.deepEqual(spineStep(letters, 0, -1, previous?.letter), { letter: "A", index: 0 });
    assert.deepEqual(spineStep(letters, 0, -1, "A"), { letter: "A", index: 0 });
  });
  test("forward steps visit both letters on each row and stop at the end", () => {
    let row = 0;
    let chosen = "A";
    const heard: string[] = [];
    for (let i = 0; i < 5; i++) {
      const next = spineStep(letters, row, 1, chosen)!;
      heard.push(next.letter);
      row = next.index;
      chosen = next.letter;
    }
    assert.deepEqual(heard, ["B", "C", "D", "E", "E"]);
  });

  test("scrolling to another section discards the earlier explicit choice", () => {
    assert.deepEqual(spineStep(letters, 2, -1, "A"), { letter: "D", index: 1 });
    assert.deepEqual(spineStep(letters, 0, 1, "gone"), { letter: "C", index: 1 });
  });

  test("reverse sorts step in list order, including the non-Latin bucket", () => {
    const reverse = [
      { letter: "#", index: 0 },
      { letter: "Z", index: 0 },
      { letter: "M", index: 1 },
      { letter: "A", index: 1 },
    ];
    assert.deepEqual(spineStep(reverse, 0, 1, "#"), { letter: "Z", index: 0 });
    assert.deepEqual(spineStep(reverse, 1, -1, "M"), { letter: "Z", index: 0 });
    assert.deepEqual(spineStep(reverse, 0, -1, "Z"), { letter: "#", index: 0 });
  });
});

/** Midday on the first of a month, in the phone's timezone. */
const time = (year: number, month: number, day = 1) => new Date(year, month - 1, day, 12).getTime();
const each = <T>(count: number, place: (at: number) => T): T[] =>
  Array.from({ length: count }, (_, at) => place(at));
const places = (entries: ReturnType<typeof dateSpineEntries>) =>
  entries.map(({ letter, index }) => `${letter}@${index}`);

describe("dateSpineEntries", () => {
  test("a list over several years has its years, each with its first row, in either direction", () => {
    const times = [
      ...each(10, () => time(2023, 5)),
      ...each(10, () => time(2024, 2)),
      ...each(10, () => time(2026, 11)),
    ];
    assert.deepEqual(places(dateSpineEntries(times)), ["2023@0", "2024@10", "2026@20"]);
    assert.deepEqual(places(dateSpineEntries(times.toReversed())), [
      "2026@0",
      "2024@10",
      "2023@20",
    ]);
  });

  test("a list within one year has its months, in either direction", () => {
    const times = [...each(20, () => time(2026, 3)), ...each(20, (at) => time(2026, 12, at + 1))];
    assert.deepEqual(places(dateSpineEntries(times)), ["2026-03@0", "2026-12@20"]);
    assert.deepEqual(places(dateSpineEntries(times.toReversed())), ["2026-12@0", "2026-03@20"]);
  });

  test("a time belongs to the month it falls in on this phone, to the last millisecond", () => {
    const next = new Date(2026, 6, 1).getTime();
    const times = [...each(12, () => next - 1), ...each(12, () => next)];
    assert.deepEqual(places(dateSpineEntries(times)), ["2026-06@0", "2026-07@12"]);
    const year = new Date(2026, 0, 1).getTime();
    assert.deepEqual(
      places(dateSpineEntries([...each(12, () => year - 1), ...each(12, () => year)])),
      ["2025@0", "2026@12"],
    );
  });

  test("release dates count by their year, or their month within one year", () => {
    const dates = [
      ...each(12, () => "1985"),
      ...each(12, () => "1985-06"),
      ...each(9, () => "1991-02-03"),
    ];
    assert.deepEqual(places(dateSpineEntries(dates)), ["1985@0", "1991@24"]);
    // Known only by its year among one year's months: no month to go to.
    assert.deepEqual(
      places(
        dateSpineEntries([...each(12, () => "1985"), "1985-06", ...each(12, () => "1985-09-21")]),
      ),
      ["1985-06@12", "1985-09@13"],
    );
  });

  test("rows without a date have no place, at either end", () => {
    const dated = [...each(12, () => time(2020, 1)), ...each(12, () => time(2021, 1))];
    assert.deepEqual(places(dateSpineEntries([null, undefined, 0, ...dated])), [
      "2020@3",
      "2021@15",
    ]);
    assert.deepEqual(places(dateSpineEntries([...dated, null])), ["2020@0", "2021@12"]);
    assert.deepEqual(dateSpineEntries(each(40, () => null)), []);
  });

  test("a single month or year, or a short list, goes without", () => {
    assert.deepEqual(dateSpineEntries(each(40, () => time(2026, 3))), []);
    assert.deepEqual(dateSpineEntries(each(40, () => "1999")), []);
    assert.deepEqual(dateSpineEntries(each(23, (at) => time(2000 + at, 1))), []);
    assert.equal(dateSpineEntries(each(24, (at) => time(2000 + at, 1))).length, 24);
  });
});

describe("a date spine's layout", () => {
  const years = (count: number) =>
    dateSpineEntries(each(count * 24, (at) => String(1950 + Math.floor(at / 24))));

  test("few places take their full height, all drawn, and only the list's own", () => {
    const layout = spineLayout(years(3), ROOMY);
    assert.deepEqual(
      layout.slots.map((slot) => [slot.letter, slot.label]),
      [
        ["1950", true],
        ["1951", true],
        ["1952", true],
      ],
    );
    assert.equal(layout.height, 3 * 16);
  });

  test("many places thin evenly, and a drag still reaches every one", () => {
    for (const [count, every] of [
      [60, 2],
      [76, 3],
    ] as const) {
      const entries = years(count);
      const layout = spineLayout(entries, { space: 500, slotHeight: 16, labelHeight: 14 });
      assert.ok(layout.height <= 500 + 1e-6);
      assert.deepEqual(
        layout.slots.flatMap((slot, place) => (slot.label ? [place] : [])),
        each(Math.ceil(count / every), (at) => at * every),
      );
      const reached = new Set(each(500, (y) => spineSlotAt(layout, y)?.target.letter));
      assert.deepEqual(
        [...reached],
        entries.map((entry) => entry.letter),
      );
    }
  });

  test("a screen reader steps through the years", () => {
    const entries = years(3);
    assert.equal(spineStep(entries, 0, 1)?.letter, "1951");
    assert.equal(spineStep(entries, 60, -1)?.letter, "1951");
  });
});

describe("a place's words", () => {
  test("a month is short on the spine and in full beside the finger, in both languages", () => {
    const words = (language: "en" | "pt-BR") => [
      spineLabel("2026-12", language),
      spineName("2026-12", language),
    ];
    assert.deepEqual(words("en"), ["Dec", "December 2026"]);
    assert.deepEqual(words("pt-BR"), ["dez", "Dezembro de 2026"]);
  });

  test("a year and a letter read as they are", () => {
    for (const place of ["2024", "M", "#"]) {
      assert.equal(spineLabel(place, "pt-BR"), place);
      assert.equal(spineName(place, "pt-BR"), place);
    }
  });

  test("the spine knows what its places are", () => {
    assert.equal(spineKind([]), "letters");
    assert.equal(spineKind([{ letter: "#", index: 0 }]), "letters");
    assert.equal(spineKind([{ letter: "2024", index: 0 }]), "years");
    assert.equal(spineKind([{ letter: "2024-06", index: 0 }]), "months");
  });
});
