import assert from "node:assert/strict";
import { test } from "node:test";
import { keptVersionNote, versionTitleFit } from "./index.ts";

const split = (title: string): [string, string] | null => {
  const kept = keptVersionNote(title);
  return kept === null ? null : [kept.head, kept.keptNote];
};

test("a version in a title's last dashed note stays in sight, the rest of the note truncates", () => {
  assert.deepEqual(split("Oceano (Ao Vivo no Rio de Janeiro – Acústico)"), [
    "Oceano (Ao Vivo no Rio de Janeiro",
    " – Acústico)",
  ]);
});

test("a bracketed or dashed version note is kept whole, with the space before it", () => {
  assert.deepEqual(split("Oceano (Ao Vivo)"), ["Oceano", " (Ao Vivo)"]);
  assert.deepEqual(split("Skyfall [Live at the Royal Albert Hall]"), [
    "Skyfall",
    " [Live at the Royal Albert Hall]",
  ]);
  assert.deepEqual(split("Skyfall - Acoustic Version"), ["Skyfall", " - Acoustic Version"]);
  assert.deepEqual(split("Skyfall — Slowed + Reverb"), ["Skyfall", " — Slowed + Reverb"]);
  assert.deepEqual(split("Despacito (En Vivo)"), ["Despacito", " (En Vivo)"]);
  assert.deepEqual(split("Garota de Ipanema (Versão Acústica)"), [
    "Garota de Ipanema",
    " (Versão Acústica)",
  ]);
});

test("every version Core recognises is kept, matched without case or accents", () => {
  for (const note of [
    "Live",
    "ao vivo",
    "ACÚSTICO",
    "Acoustic",
    "Remix",
    "Cover",
    "Instrumental",
    "Karaoke",
    "Slowed",
    "Sped Up",
    "Reverb",
    "Nightcore",
    "8D Audio",
  ])
    assert.deepEqual(split(`Song (${note})`), ["Song", ` (${note})`], note);
});

test("a version later in a note keeps from the version, with the year that names it", () => {
  assert.deepEqual(split("Oceano – Remasterizado Deluxe Edition 2023 Remix"), [
    "Oceano – Remasterizado Deluxe Edition",
    " 2023 Remix",
  ]);
  assert.deepEqual(split("Song (Extended Club Remix)"), ["Song (Extended Club", " Remix)"]);
});

test("remaster, deluxe and years are not versions: the title truncates as today", () => {
  assert.equal(keptVersionNote("Skyfall - Remastered 2012"), null);
  assert.equal(keptVersionNote("Oceano (Deluxe Edition)"), null);
  assert.equal(keptVersionNote("Song (2011 Remaster)"), null);
  assert.equal(keptVersionNote("Song (1999)"), null);
  assert.equal(keptVersionNote("Skyfall (Official Lyric Video)"), null);
  assert.equal(keptVersionNote("Love Is Blind (feat. Someone)"), null);
});

test("version words in the main title are not a note", () => {
  assert.equal(keptVersionNote("Live and Let Die"), null);
  assert.equal(keptVersionNote("Cover Me Up"), null);
  assert.equal(keptVersionNote("Skyfall slowed"), null);
  assert.equal(keptVersionNote("Oceano"), null);
  assert.equal(keptVersionNote(""), null);
  // A note with nothing before it has no head to truncate.
  assert.equal(keptVersionNote("(Live)"), null);
});

test("a version note followed by other notes keeps them all after it", () => {
  assert.deepEqual(split("Song (Live) [2011 Remaster]"), ["Song", " (Live) [2011 Remaster]"]);
  assert.deepEqual(split("Song (Live at Wembley) - Deluxe"), [
    "Song",
    " (Live at Wembley) - Deluxe",
  ]);
});

test("head and kept note always join back into the title", () => {
  for (const title of [
    "Oceano (Ao Vivo no Rio de Janeiro – Acústico)",
    "Oceano – Remasterizado Deluxe Edition 2023 Remix",
    "Song   (Live)",
    "Song (feat. A) (Remix)",
  ]) {
    const kept = keptVersionNote(title);
    assert.notEqual(kept, null, title);
    assert.equal(kept!.head + kept!.keptNote, title);
    assert.equal(kept!.head, kept!.head.trimEnd(), title);
  }
});

test("words after a closing bracket go on with the title: they aren't a note", () => {
  assert.equal(keptVersionNote("(I Can) Live Again"), null);
  assert.equal(keptVersionNote("Song (feat. Someone) Remix"), null);
  assert.equal(keptVersionNote("Song [Bonus] Live Forever"), null);
  // The note stays from its bracket; the title after it comes along, unsplit.
  assert.deepEqual(split("Song (Live) Part 2"), ["Song", " (Live) Part 2"]);
  assert.deepEqual(split("Song (feat. Someone) Remix - Acoustic"), [
    "Song (feat. Someone) Remix",
    " - Acoustic",
  ]);
});

const fit = (title: string) => versionTitleFit(keptVersionNote(title)!);

test("a long note gives way before the name, a short one stays whole (#2741)", () => {
  for (const title of ["Oceano (Live)", "Oceano (Ao Vivo)", "Oceano (Acústico)", "Oceano - Remix"])
    assert.equal(fit(title).noteYields, false, title);
  for (const title of [
    "Comfortably Awake (Live In Lisbon)",
    "Oceano (Versão Acústica)",
    "Oceano (Live) [2011 Remaster]",
  ])
    assert.equal(fit(title).noteYields, true, title);
});

test("a note needs room for its first letters, or for all of a short one (#2741)", () => {
  const long = fit("Comfortably Awake (Live In Lisbon)").noteFloor;
  assert.ok(long > 2.8 && long < 3.4, String(long));
  assert.equal(fit("Oceano (Live at Wembley)").noteFloor, long);
  // Selecting at font scale 1 leaves 108 dp beside a spine: the note still shows.
  const acoustic = fit("Garden of Small Machines (Acústico)");
  assert.ok((acoustic.nameFloor + acoustic.noteFloor) * 16 < 108);
  // " 8D)" is narrower than three letters and an ellipsis.
  assert.ok(fit("Oceano (8D)").noteFloor < 2.5);
});

test("the name keeps about three letters, and never more room than it draws in (#2741)", () => {
  assert.equal(fit("Comfortably Awake (Live)").nameFloor, 2.8);
  // "Ill" draws in about 0.8 em: a wider floor would leave a gap before its note.
  const narrow = fit("Ill (Live)").nameFloor;
  assert.ok(narrow > 0.6 && narrow < 0.82, String(narrow));
  // Letters of unknown width count as narrow ones.
  assert.ok(fit("夜に (Live)").nameFloor < 1);
});
