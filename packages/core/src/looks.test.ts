import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  launcherIcons,
  checkLookName,
  chooseCustomInk,
  pageTopCustomColour,
  chooseThemeSwatch,
  saveInk,
  chooseSavedInk,
  removeSavedInk,
  DEFAULT_THEME_CHOICE,
  lookIconSwitch,
  lookMatches,
  lookSaveOffer,
  checkedLook,
  yourLooksRow,
  lookCardSpoken,
  communityLookRow,
  communityLookId,
  isLookApplierId,
  lookApplierKey,
  lookApplyCounts,
  lookGallerySort,
  lookGalleryPath,
  lookPublishOffer,
  yourLookMenu,
  communityLookMenu,
  lookAuthor,
  lookAuthorLine,
  lookCopy,
  renamedLooks,
  restoredLooks,
  LOOKS_PUBLISHED_MAX,
  publishedLooks,
  readLookGalleryPage,
  type LookRow,
  updatedLook,
  suggestedLookName,
  lookDifferences,
  lookChangedNotice,
  lookSnapshot,
  lookStoredSettings,
  readAppearance,
  readGlassSettings,
  readLookRows,
  readLookSnapshot,
  readPageGradient,
  readThemeChoice,
  sameThemeChoice,
  writeGlassSettings,
  writeLookRows,
  writeLookSnapshot,
  type StoredAppearance,
} from "./index.ts";
import { ptBR as pt } from "./cataloguePtBr.ts";

const LAUNCHER_ICONS = launcherIcons();

const tuned = chooseCustomInk(
  chooseThemeSwatch(DEFAULT_THEME_CHOICE, "dark", "slate"),
  "primary",
  "#3366ff",
);

/** A phone with every Appearance option moved off its default, as the key-value store holds them. */
const tunedPhone: StoredAppearance = {
  appearance: "dark",
  theme: JSON.stringify(tuned),
  pageGradient: "primary",
  nowPlayingColours: "on",
  glass: writeGlassSettings({ blur: 48, refraction: 0, tint: 50, rim: 200 }),
  icon: LAUNCHER_ICONS[3]!.id,
};

/** A phone as shipped: nothing stored but the icon. */
const shippedPhone: StoredAppearance = {
  appearance: null,
  theme: null,
  pageGradient: null,
  nowPlayingColours: "off",
  glass: null,
  icon: LAUNCHER_ICONS[0]!.id,
};

describe("a Look's snapshot", () => {
  test("keeps every Appearance option, which applies back as it was stored", () => {
    const snapshot = readLookSnapshot(writeLookSnapshot(lookSnapshot(tunedPhone)));
    const stored = lookStoredSettings(snapshot, tunedPhone.theme);
    assert.equal(readAppearance(stored.appearance ?? null), "dark");
    assert.ok(sameThemeChoice(readThemeChoice(stored.theme ?? null), tuned));
    assert.equal(readPageGradient(stored.pageGradient ?? null), "custom");
    assert.equal(stored.nowPlayingColours, "on");
    assert.deepEqual(readGlassSettings(stored.glass ?? null), {
      blur: 48,
      refraction: 0,
      tint: 50,
      rim: 200,
    });
    assert.equal(stored.icon, LAUNCHER_ICONS[3]!.id);
  });

  test("of a phone as shipped holds the defaults, so applying it resets a tuned phone", () => {
    const stored = lookStoredSettings(lookSnapshot(shippedPhone), shippedPhone.theme);
    // System and Off are what nothing stored reads as.
    assert.equal(stored.appearance, null);
    assert.ok(sameThemeChoice(readThemeChoice(stored.theme ?? null), DEFAULT_THEME_CHOICE));
    assert.equal(stored.pageGradient, null);
    assert.equal(stored.nowPlayingColours, "off");
    assert.ok(lookMatches(lookSnapshot(shippedPhone), shippedPhone));
    assert.ok(!lookMatches(lookSnapshot(shippedPhone), tunedPhone));
  });

  test("missing a field leaves that option as it is", () => {
    const snapshot = readLookSnapshot(JSON.stringify({ appearance: "light" }));
    assert.deepEqual(lookStoredSettings(snapshot, null), { appearance: "light" });
  });

  test("ignores fields it doesn't know and values it can't read", () => {
    const snapshot = readLookSnapshot(
      JSON.stringify({
        appearance: "purple",
        pageGradient: "cover",
        icon: "no_such_icon",
        glass: "thick",
        theme: 4,
        wallpaper: "stars",
      }),
    );
    assert.deepEqual(lookStoredSettings(snapshot, null), {
      pageGradient: "on",
      nowPlayingColours: "on",
    });
  });

  test("that isn't JSON holds nothing", () => {
    assert.deepEqual(lookStoredSettings(readLookSnapshot("{oops"), null), {});
  });

  test("keeps theme fields a newer Wave added, for that Wave to read", () => {
    const theme = JSON.stringify({ ...tuned, customLight: "#102030" });
    const stored = lookStoredSettings(lookSnapshot({ ...tunedPhone, theme }), theme);
    assert.equal(JSON.parse(stored.theme ?? "{}").customLight, "#102030");
  });
});

describe("whether the current Appearance matches a Look", () => {
  test("matches the phone it was taken on", () => {
    assert.ok(lookMatches(lookSnapshot(tunedPhone), tunedPhone));
    const legacy = { pageGradient: "off" };
    assert.ok(lookMatches(legacy, shippedPhone));
    const enabled = { ...shippedPhone, nowPlayingColours: "on" };
    assert.ok(!lookMatches(legacy, enabled));
    assert.deepEqual(lookDifferences(legacy, lookSnapshot(enabled)), ["nowPlayingColours"]);
    assert.ok(lookMatches(lookSnapshot(enabled), enabled));
  });

  test("stops matching once any option changes", () => {
    const look = lookSnapshot(tunedPhone);
    const changes: Partial<StoredAppearance>[] = [
      { appearance: "light" },
      { theme: JSON.stringify(chooseThemeSwatch(tuned, "light", "sand")) },
      { pageGradient: null },
      { glass: writeGlassSettings({ blur: 8, refraction: 0, tint: 50, rim: 200 }) },
      { icon: LAUNCHER_ICONS[1]!.id },
    ];
    for (const change of changes) assert.ok(!lookMatches(look, { ...tunedPhone, ...change }));
  });

  test("leaves out the options a Look doesn't hold", () => {
    const look = readLookSnapshot(JSON.stringify({ appearance: "dark" }));
    assert.ok(lookMatches(look, tunedPhone));
    assert.ok(!lookMatches(look, shippedPhone));
  });
});

describe("a Look over this phone's saved colours", () => {
  /** Someone else's phone: a custom primary and secondary, each among its saved colours. */
  const theirs = saveInk(
    saveInk(
      chooseCustomInk(
        chooseCustomInk(DEFAULT_THEME_CHOICE, "primary", "#3366ff"),
        "secondary",
        "#ff8800",
      ),
      "primary",
      "#3366ff",
    ),
    "secondary",
    "#ff8800",
  );
  const theirLook = lookSnapshot({ ...tunedPhone, theme: JSON.stringify(theirs) });
  /** This phone: its own saved colours in every row. */
  const mine = saveInk(
    saveInk(
      saveInk(saveInk(DEFAULT_THEME_CHOICE, "primary", "#e8c454"), "secondary", "#00e5ff"),
      "light",
      "#e1eadc",
    ),
    "dark",
    "#0a1113",
  );
  const myPhone: StoredAppearance = { ...shippedPhone, theme: JSON.stringify(mine) };

  test("applies the Look's colours and keeps this phone's saved colours", () => {
    const applied = readThemeChoice(lookStoredSettings(theirLook, myPhone.theme).theme ?? null);
    assert.equal(applied.primary, "custom");
    assert.equal(applied.customPrimary, "#3366ff");
    assert.equal(applied.customSecondary, "#ff8800");
    assert.deepEqual(applied.savedPrimary, ["#e8c454"]);
    assert.deepEqual(applied.savedSecondary, ["#00e5ff"]);
    assert.deepEqual(applied.savedLight, ["#e1eadc"]);
    assert.deepEqual(applied.savedDark, ["#0a1113"]);
  });

  test("matches once applied, though it was saved with other colours", () => {
    const applied = { ...myPhone, ...lookStoredSettings(theirLook, myPhone.theme) };
    assert.ok(lookMatches(theirLook, applied));
  });

  test("still matches after a colour is saved or removed", () => {
    const appliedTheme = readThemeChoice(
      lookStoredSettings(theirLook, myPhone.theme).theme ?? null,
    );
    const applied = { ...myPhone, ...lookStoredSettings(theirLook, myPhone.theme) };
    for (const theme of [
      saveInk(appliedTheme, "primary", "#123456"),
      removeSavedInk(appliedTheme, "secondary", "#00e5ff"),
    ])
      assert.ok(lookMatches(theirLook, { ...applied, theme: JSON.stringify(theme) }));
  });
});

describe("a Look whose colour was saved on its author's phone", () => {
  // Their primary is a saved colour, X, while the custom swatch kept U.
  const theirs = chooseSavedInk(
    saveInk(chooseCustomInk(DEFAULT_THEME_CHOICE, "primary", "#3366ff"), "primary", "#3366ff"),
    "primary",
    "#3366ff",
  );
  const withU = { ...theirs, unsavedPrimary: "#22aa44" };
  const look = lookSnapshot({ ...shippedPhone, theme: JSON.stringify(withU) });

  test("still matches after this phone saves its colour", () => {
    const applied = lookStoredSettings(look, null).theme ?? null;
    const saved = saveInk(readThemeChoice(applied), "primary", "#3366ff");
    assert.ok(lookMatches(look, { ...shippedPhone, theme: JSON.stringify(saved) }));
  });
});

describe("a Look's name", () => {
  test("is trimmed", () => {
    assert.deepEqual(checkLookName("  Night drive \n"), { ok: true, name: "Night drive" });
  });

  test("is required", () => {
    assert.deepEqual(checkLookName("   "), { ok: false, problem: "empty" });
  });

  test("takes at most 40 characters, an emoji counting as one", () => {
    assert.equal(checkLookName("a".repeat(40)).ok, true);
    assert.equal(checkLookName(`${"a".repeat(39)}🌊`).ok, true);
    assert.deepEqual(checkLookName("a".repeat(41)), { ok: false, problem: "tooLong" });
  });
});

describe("the app icon a Look asks for", () => {
  const launcher = { dropsHomeScreenIcon: true };

  test("asks first when it differs from this phone's icon", () => {
    const change = lookIconSwitch(LAUNCHER_ICONS[0]!, lookSnapshot(tunedPhone), launcher, pt);
    assert.equal(change?.icon.id, LAUNCHER_ICONS[3]!.id);
    assert.equal(change?.warning.title, pt.settings.launcherIcon.title);
    assert.equal(change?.warning.alternativeLabel, pt.settings.launcherIcon.no);
  });

  test("asks nothing when it's this phone's icon, or the Look holds none", () => {
    assert.equal(lookIconSwitch(LAUNCHER_ICONS[3]!, lookSnapshot(tunedPhone), launcher), null);
    assert.equal(lookIconSwitch(LAUNCHER_ICONS[3]!, readLookSnapshot("{}"), launcher), null);
  });
});

describe("the Looks kept on this phone", () => {
  test("read back as written", () => {
    const rows = [
      { id: "a", name: "Night", snapshot: "{}", published: false, updatedAt: 5 },
      { id: "b", name: "Day", snapshot: '{"appearance":"light"}', published: true, updatedAt: 9 },
    ];
    assert.deepEqual(readLookRows(writeLookRows(rows)), rows);
  });

  test("skip rows they can't read", () => {
    const stored = JSON.stringify([
      { id: "a", name: "Night", snapshot: "{}", published: false, updatedAt: 5 },
      { id: 7, name: "Broken" },
      "junk",
    ]);
    assert.deepEqual(
      readLookRows(stored).map((row) => row.id),
      ["a"],
    );
    assert.deepEqual(readLookRows(null), []);
    assert.deepEqual(readLookRows("nope"), []);
  });
});

/** The Look saved on the tuned phone, as a row. */
const night = {
  id: "night",
  name: "Night",
  snapshot: writeLookSnapshot(lookSnapshot(tunedPhone)),
  published: true,
  updatedAt: 5,
};
const day = {
  id: "day",
  name: "Day",
  snapshot: writeLookSnapshot(lookSnapshot(shippedPhone)),
  published: false,
  updatedAt: 6,
};

describe("what Save offers", () => {
  const changed: StoredAppearance = { ...tunedPhone, pageGradient: null };

  test("after an option changes on an applied Look: Update it or Save as New", () => {
    const offer = lookSaveOffer("night", [day, night], changed);
    assert.equal(offer.kind, "updateOrNew");
    assert.ok(offer.kind === "updateOrNew");
    assert.equal(offer.look.id, "night");
    assert.equal(offer.question.action.label, "Update Night");
    assert.equal(offer.question.alternativeLabel, "Save as New");
    const ptBR = lookSaveOffer("night", [night], changed, pt);
    assert.ok(ptBR.kind === "updateOrNew");
    assert.equal(ptBR.question.action.label, "Atualizar Night");
    assert.equal(ptBR.question.alternativeLabel, "Salvar como novo");
  });

  test("a new Look when nothing changed since applying, nothing was applied, or the applied Look is gone", () => {
    assert.equal(lookSaveOffer("night", [night], tunedPhone).kind, "new");
    assert.equal(lookSaveOffer(null, [night], changed).kind, "new");
    assert.equal(lookSaveOffer("gone", [night], changed).kind, "new");
  });
});

describe("the check on the applied Look", () => {
  test("shows while the Appearance matches it, goes after a change, and comes back when it matches again", () => {
    assert.equal(checkedLook("night", [day, night], tunedPhone), "night");
    assert.equal(checkedLook("night", [day, night], { ...tunedPhone, appearance: "light" }), null);
    assert.equal(checkedLook("night", [day, night], tunedPhone), "night");
  });

  test("shows on no other Look, even one that matches, and on none when nothing was applied", () => {
    const twin = { ...night, id: "twin", name: "Twin" };
    assert.equal(checkedLook("night", [twin, night], tunedPhone), "night");
    assert.equal(checkedLook(null, [night], tunedPhone), null);
    assert.equal(checkedLook("gone", [night], tunedPhone), null);
  });
});

describe("the Your Looks row", () => {
  const draft = { ...day, id: "draft", name: "Draft", published: false };
  const states = (row: ReturnType<typeof yourLooksRow>) =>
    row.cards.map(({ look, state, badge }) => [look.id, state, badge]);

  test("the applied Look says Applied while the Appearance matches it", () => {
    const row = yourLooksRow("night", [day, night], tunedPhone);
    assert.deepEqual(states(row), [
      ["day", "none", false],
      ["night", "applied", true],
    ]);
    assert.equal(row.current, false);
  });

  test("the applied Look says Changed once it no longer matches, keeping its published badge", () => {
    const changed: StoredAppearance = { ...tunedPhone, pageGradient: "off" };
    const row = yourLooksRow("night", [day, night], changed);
    assert.deepEqual(states(row), [
      ["day", "none", false],
      ["night", "changed", true],
    ]);
  });

  test("a published Look that isn't applied says Published", () => {
    const row = yourLooksRow("day", [day, night], shippedPhone);
    assert.deepEqual(states(row), [
      ["day", "applied", false],
      ["night", "published", true],
    ]);
  });

  test("a Look never applied that matches says Applied when no other one is", () => {
    assert.deepEqual(states(yourLooksRow(null, [day, night], tunedPhone)), [
      ["day", "none", false],
      ["night", "applied", true],
    ]);
    assert.deepEqual(states(yourLooksRow("community:abc", [night], tunedPhone)), [
      ["night", "applied", true],
    ]);
  });

  test("only one card says Applied: the applied Look over a twin, else the first that matches", () => {
    const twin = { ...night, id: "twin", name: "Twin", published: false };
    assert.deepEqual(states(yourLooksRow("night", [twin, night], tunedPhone)), [
      ["twin", "none", false],
      ["night", "applied", true],
    ]);
    assert.deepEqual(states(yourLooksRow(null, [twin, night], tunedPhone)), [
      ["twin", "applied", false],
      ["night", "published", true],
    ]);
  });

  test("Changed shows only on this phone's applied Look", () => {
    const changed: StoredAppearance = { ...tunedPhone, appearance: "light" };
    assert.deepEqual(states(yourLooksRow(null, [draft, night], changed)), [
      ["draft", "none", false],
      ["night", "published", true],
    ]);
  });

  test("the Current card shows when the Appearance matches none of your Looks", () => {
    const changed: StoredAppearance = { ...tunedPhone, appearance: "light" };
    assert.equal(yourLooksRow("night", [night], changed).current, true);
    assert.equal(yourLooksRow(null, [], shippedPhone).current, true);
    assert.equal(yourLooksRow(null, [day], shippedPhone).current, false);
    assert.equal(yourLooksRow("night", [day, night], tunedPhone).current, false);
  });

  test("TalkBack reads each card's state, and Published when only the badge shows it", () => {
    assert.equal(lookCardSpoken("applied", false), "Applied");
    assert.equal(lookCardSpoken("applied", true), "Applied, Published");
    assert.equal(lookCardSpoken("changed", true), "Changed, Published");
    assert.equal(lookCardSpoken("published", true), "Published");
    assert.equal(lookCardSpoken("none", false), null);
    assert.equal(lookCardSpoken("changed", false, pt), "Alterado");
    assert.equal(lookCardSpoken("applied", true, pt), "Aplicado, Publicado");
  });

  test("keeps your Looks in the order saved", () => {
    const row = yourLooksRow(null, [night, draft, day], shippedPhone);
    assert.deepEqual(
      row.cards.map(({ look }) => look.id),
      ["night", "draft", "day"],
    );
  });
});

describe("updating a Look", () => {
  test("overwrites its snapshot and keeps its id, name and published", () => {
    const changed: StoredAppearance = { ...tunedPhone, appearance: "light" };
    const updated = updatedLook(night, changed, 42);
    assert.deepEqual(
      { id: updated.id, name: updated.name, published: updated.published },
      { id: "night", name: "Night", published: true },
    );
    assert.equal(updated.updatedAt, 42);
    assert.ok(lookMatches(readLookSnapshot(updated.snapshot), changed));
    assert.ok(!lookMatches(readLookSnapshot(updated.snapshot), tunedPhone));
  });
});

const looksOf = (published: number, total = published): LookRow[] =>
  Array.from({ length: total }, (_, i) => ({
    id: `look-${i}`,
    name: `Look ${i}`,
    snapshot: writeLookSnapshot(lookSnapshot(tunedPhone)),
    published: i < published,
    updatedAt: i,
  }));

describe("publishing a Look", () => {
  test("signed out, Publish leads to sign-in and publishes nothing", () => {
    const rows = looksOf(0, 1);
    assert.deepEqual(lookPublishOffer(rows, "look-0", { signedIn: false }), {
      kind: "signIn",
    });
  });

  test("signed in, the Publish sheet says who will see it and how many are published", () => {
    const rows = looksOf(4, 6);
    const offer = lookPublishOffer(rows, "look-5", { signedIn: true });
    assert.equal(offer.kind, "sheet");
    if (offer.kind !== "sheet") return;
    assert.equal(offer.heading, "Publish Look 5");
    assert.match(offer.notice, /Google name and photo/);
    assert.equal(offer.published, 4);
    assert.equal(offer.line, "4 of 20 published");
    assert.equal(offer.allowed, true);
    const inPortuguese = lookPublishOffer(rows, "look-5", { signedIn: true }, pt);
    assert.equal(inPortuguese.kind === "sheet" && inPortuguese.heading, "Publicar Look 5");
    assert.equal(inPortuguese.kind === "sheet" && inPortuguese.line, "4 de 20 publicados");
  });

  test(`at ${LOOKS_PUBLISHED_MAX} published, the sheet refuses and says to unpublish one first`, () => {
    assert.equal(LOOKS_PUBLISHED_MAX, 20);
    const nineteen = looksOf(19, 21);
    const offer = lookPublishOffer(nineteen, "look-19", { signedIn: true });
    assert.equal(offer.kind === "sheet" && offer.allowed, true);
    const twenty = publishedLooks(nineteen, "look-19", true);
    const refused = lookPublishOffer(twenty, "look-20", { signedIn: true });
    assert.equal(refused.kind, "sheet");
    if (refused.kind !== "sheet") return;
    assert.equal(refused.allowed, false);
    assert.equal(refused.published, 20);
    assert.match(refused.line, /Unpublish one first/);
    // Unpublishing one makes room.
    const nineteenAgain = publishedLooks(twenty, "look-0", false);
    const again = lookPublishOffer(nineteenAgain, "look-20", { signedIn: true });
    assert.equal(again.kind === "sheet" && again.allowed, true);
  });

  test("a published Look offers Unpublish, even past the limit or signed out", () => {
    const rows = looksOf(21, 21);
    assert.deepEqual(lookPublishOffer(rows, "look-20", { signedIn: false }), {
      kind: "unpublish",
    });
  });

  test("publishing or unpublishing changes only that Look's published, keeping its snapshot", () => {
    const rows = looksOf(0, 2);
    const after = publishedLooks(rows, "look-1", true);
    assert.deepEqual(after[0], rows[0]);
    assert.deepEqual(after[1], { ...rows[1], published: true });
    assert.equal(publishedLooks(after, "look-1", true), after);
  });
});

describe("the community gallery's pages", () => {
  test("ask the service for the newest first, and for the next page by its cursor", () => {
    assert.equal(lookGalleryPath("popular", null), "/v1/looks?sort=popular");
    assert.equal(lookGalleryPath("popular", "24"), "/v1/looks?sort=popular&cursor=24");
    assert.equal(lookGalleryPath("new", null), "/v1/looks?sort=new");
    assert.equal(lookGalleryPath("new", "24"), "/v1/looks?sort=new&cursor=24");
  });

  test("read the Looks with their author's name and photo, skipping any it can't read", () => {
    const body = JSON.stringify({
      looks: [
        {
          id: "a1",
          name: "Night",
          snapshot: '{"appearance":"dark"}',
          author: { name: "Ana Lima", photoUrl: "https://lh3.googleusercontent.com/a/ana" },
        },
        { id: "a2", name: "No author", snapshot: "{}", author: { name: null, photoUrl: null } },
        { id: "broken", name: 3 },
      ],
      next: "24",
    });
    assert.deepEqual(readLookGalleryPage(body), {
      looks: [
        {
          id: "a1",
          name: "Night",
          snapshot: '{"appearance":"dark"}',
          author: { name: "Ana Lima", photoUrl: "https://lh3.googleusercontent.com/a/ana" },
        },
        { id: "a2", name: "No author", snapshot: "{}", author: { name: null, photoUrl: null } },
      ],
      next: "24",
    });
    assert.equal(readLookGalleryPage("not json"), null);
    assert.equal(readLookGalleryPage('{"looks":"no"}'), null);
  });

  test("a community Look applies as a Look row of its own, never published", () => {
    const row = communityLookRow({
      id: "a1",
      name: "Night",
      snapshot: '{"appearance":"dark"}',
      author: { name: "Ana", photoUrl: null },
    });
    assert.deepEqual(row, {
      id: "community:a1",
      name: "Night",
      snapshot: '{"appearance":"dark"}',
      published: false,
      updatedAt: 0,
    });
  });
});

describe("which applies of a community Look count", () => {
  test("Popular is the gallery's sort when none is asked, and New the other", () => {
    assert.equal(lookGallerySort(null), "popular");
    assert.equal(lookGallerySort("popular"), "popular");
    assert.equal(lookGallerySort("new"), "new");
    assert.equal(lookGallerySort("random"), null);
  });

  test("Apply on a community Look records it by its gallery id; one's own Looks record nothing", () => {
    assert.equal(communityLookId("community:a1"), "a1");
    assert.equal(communityLookId("lx3k-9a8b7c6d"), null);
    assert.equal(communityLookId("community:"), null);
  });

  test("an account applying counts, the Look's author applying doesn't", () => {
    const bo = { kind: "account", id: "account-bo" } as const;
    const ana = { kind: "account", id: "account-ana" } as const;
    assert.equal(lookApplyCounts(bo, "account-ana"), true);
    assert.equal(lookApplyCounts(ana, "account-ana"), false);
  });

  test("a signed-out phone counts by its own applier id, never as an account", () => {
    const phone = { kind: "phone", id: "account-ana" } as const;
    assert.equal(lookApplyCounts(phone, "account-ana"), true);
    assert.notEqual(lookApplierKey(phone), lookApplierKey({ kind: "account", id: "account-ana" }));
  });

  test("the same applier keeps one key however often it applies, so it counts once", () => {
    const keys = new Set(
      [1, 2, 3].map(() => lookApplierKey({ kind: "phone", id: "Qm9vb3Bob25lLWFwcGxpZXI" })),
    );
    assert.equal(keys.size, 1);
    assert.notEqual(
      lookApplierKey({ kind: "phone", id: "Qm9vb3Bob25lLWFwcGxpZXI" }),
      lookApplierKey({ kind: "phone", id: "QW5vdGhlcnBob25lLWFwcGxp" }),
    );
  });

  test("a phone's applier id is 16 to 64 letters, digits, _ or -", () => {
    assert.equal(isLookApplierId("Qm9vb3Bob25lLWFwcGxpZXI"), true);
    assert.equal(isLookApplierId("a".repeat(64)), true);
    assert.equal(isLookApplierId("short"), false);
    assert.equal(isLookApplierId("a".repeat(65)), false);
    assert.equal(isLookApplierId("has space in it, too long"), false);
    assert.equal(isLookApplierId(42), false);
  });
});

describe("the name the Save sheet suggests", () => {
  const named = (...names: string[]): LookRow[] =>
    names.map((name, index) => ({ ...day, id: `look-${index}`, name }));

  test("is Look N, N one past how many Looks you have", () => {
    assert.equal(suggestedLookName([]), "Look 1");
    assert.equal(suggestedLookName(named("Night", "Mist", "Amber")), "Look 4");
    assert.equal(suggestedLookName(named("Night", "Mist", "Amber"), pt), "Visual 4");
  });

  test("skips names in use, whatever their case or the space around them", () => {
    assert.equal(suggestedLookName(named("Night", "look 3")), "Look 4");
    assert.equal(suggestedLookName(named(" Look 2 ", "Look 3", "Look 4")), "Look 5");
    assert.equal(suggestedLookName(named("Visual 2", "Visual 3"), pt), "Visual 4");
  });
});

describe("what differs from a saved Look", () => {
  const saved = lookSnapshot(tunedPhone);
  const now = (changes: Partial<StoredAppearance>) => lookSnapshot({ ...tunedPhone, ...changes });

  test("nothing, for the Appearance it was saved from", () => {
    assert.deepEqual(lookDifferences(saved, now({})), []);
  });

  test("names each group that changed: Mode, Theme, Colour at the Top, Now Playing, Glass, then Icon", () => {
    assert.deepEqual(
      lookDifferences(
        saved,
        now({
          icon: LAUNCHER_ICONS[0]!.id,
          glass: writeGlassSettings({ blur: 12, refraction: 0, tint: 50, rim: 200 }),
          pageGradient: "off",
          nowPlayingColours: "off",
          theme: null,
          appearance: "light",
        }),
      ),
      ["mode", "theme", "pageGradient", "nowPlayingColours", "glass", "icon"],
    );
    assert.deepEqual(
      lookDifferences(
        saved,
        now({ glass: writeGlassSettings({ blur: 48, refraction: 0, tint: 50, rim: 0 }) }),
      ),
      ["glass"],
    );
    assert.deepEqual(lookDifferences(saved, now({ appearance: "light", icon: null })), [
      "mode",
      "icon",
    ]);
  });

  test("leaves out the groups the saved Look doesn't hold", () => {
    const { glass: _glass, icon: _icon, ...older } = saved;
    assert.deepEqual(lookDifferences(older, now({ glass: null, icon: null })), []);
  });
});

describe("the Changed notice under Your Looks", () => {
  const glassChanged: StoredAppearance = {
    ...tunedPhone,
    glass: writeGlassSettings({ blur: 12, refraction: 0, tint: 50, rim: 200 }),
  };
  const draft = { ...night, id: "draft", name: "Draft", published: false };

  test("shows while this phone's applied Look of yours is Changed, naming what differs", () => {
    const notice = lookChangedNotice("draft", [day, draft], glassChanged);
    assert.ok(notice !== null);
    assert.equal(notice.look.id, "draft");
    assert.equal(notice.heading, "You changed Draft");
    assert.equal(notice.differences, "Glass differs from the saved Look.");
    assert.equal(notice.update, "Update Draft");
    assert.equal(notice.footnote, null);
  });

  test("names several groups in order, in both languages", () => {
    const changed = { ...glassChanged, appearance: "light", pageGradient: "off" };
    assert.equal(
      lookChangedNotice("draft", [draft], changed)?.differences,
      "Mode, Colour at the Top and Glass differ from the saved Look.",
    );
    const ptBR = lookChangedNotice("draft", [draft], changed, pt);
    assert.equal(ptBR?.heading, "Você mudou Draft");
    assert.equal(ptBR?.differences, "Modo, cor no topo e vidro diferentes do salvo.");
    assert.equal(ptBR?.update, "Atualizar Draft");
    assert.equal(
      lookChangedNotice("draft", [draft], glassChanged, pt)?.differences,
      "Vidro diferente do salvo.",
    );
  });

  test("a published Look's says Update changes it in Community Looks too", () => {
    assert.equal(
      lookChangedNotice("night", [night], glassChanged)?.footnote,
      "Also updates it in Community Looks.",
    );
    assert.equal(
      lookChangedNotice("night", [night], glassChanged, pt)?.footnote,
      "Também atualiza nos visuais da comunidade.",
    );
  });

  test("doesn't show while it matches, with nothing applied, or for a community Look", () => {
    assert.equal(lookChangedNotice("night", [night], tunedPhone), null);
    assert.equal(lookChangedNotice(null, [night], glassChanged), null);
    assert.equal(lookChangedNotice("community:abc", [night], glassChanged), null);
    assert.equal(lookChangedNotice("gone", [night], glassChanged), null);
  });
});

describe("your Look's menu", () => {
  const night: LookRow = {
    id: "night",
    name: "Night",
    snapshot: writeLookSnapshot(lookSnapshot(tunedPhone)),
    published: false,
    updatedAt: 1,
  };
  const mist: LookRow = { ...night, id: "mist", name: "Mist", published: true };
  const glassChanged: StoredAppearance = {
    ...tunedPhone,
    glass: writeGlassSettings({ blur: 10, refraction: 0, tint: 50, rim: 200 }),
  };
  const actions = (menu: ReturnType<typeof yourLookMenu>) => menu?.entries.map((e) => e.action);

  test("offers Apply, Rename, Publish with the count, then Delete in the destructive colour", () => {
    const menu = yourLookMenu("night", "night", [night, mist], tunedPhone, { publishing: true });
    assert.ok(menu !== null);
    assert.equal(menu.look, night);
    assert.equal(menu.state, "applied");
    assert.equal(menu.stateText, "Applied");
    assert.deepEqual(actions(menu), ["apply", "rename", "publish", "delete"]);
    assert.deepEqual(
      menu.entries.map((e) => e.label),
      ["Apply", "Rename", "Publish", "Delete"],
    );
    assert.equal(menu.entries[2]?.detail, "1 of 20 published");
    assert.deepEqual(
      menu.entries.map((e) => e.destructive),
      [false, false, false, true],
    );
  });

  test("offers Update with Current Appearance only when the Appearance differs from it", () => {
    const menu = yourLookMenu("night", "night", [night], glassChanged, { publishing: true });
    assert.equal(menu?.state, "changed");
    assert.equal(menu?.stateText, "Changed");
    assert.deepEqual(actions(menu), ["apply", "update", "rename", "publish", "delete"]);
    assert.equal(menu?.entries[1]?.label, "Update with Current Appearance");
  });

  test("a published Look offers Unpublish with the count, and says Published", () => {
    const menu = yourLookMenu("mist", "night", [night, mist], tunedPhone, { publishing: true });
    assert.equal(menu?.stateText, "Published");
    assert.equal(menu?.badge, true);
    const unpublish = menu?.entries.find((e) => e.action === "unpublish");
    assert.equal(unpublish?.label, "Unpublish");
    assert.equal(unpublish?.detail, "1 of 20 published");
  });

  test("a build without a Wave account offers no Publish", () => {
    const menu = yourLookMenu("night", null, [night], glassChanged, { publishing: false });
    assert.deepEqual(actions(menu), ["apply", "update", "rename", "delete"]);
    assert.equal(menu?.stateText, null);
  });

  test("in Portuguese", () => {
    const menu = yourLookMenu("mist", "mist", [mist], glassChanged, { publishing: true }, pt);
    assert.deepEqual(
      menu?.entries.map((e) => [e.label, e.detail]),
      [
        ["Aplicar", null],
        ["Atualizar com a aparência atual", null],
        ["Renomear", null],
        ["Despublicar", "1 de 20 publicados"],
        ["Apagar", null],
      ],
    );
    assert.equal(menu?.stateText, "Alterado");
  });

  test("a Look that isn't yours has none", () => {
    assert.equal(yourLookMenu("gone", null, [night], tunedPhone, { publishing: true }), null);
  });
});

describe("a community Look's menu", () => {
  test("offers Apply and Save to My Looks, under its name and author", () => {
    const menu = communityLookMenu("Peach", "Rafa");
    assert.equal(menu.name, "Peach");
    assert.equal(menu.byline, "by Rafa");
    assert.deepEqual(
      menu.entries.map((e) => [e.action, e.label]),
      [
        ["apply", "Apply"],
        ["saveCopy", "Save to My Looks"],
      ],
    );
    const pt_ = communityLookMenu("Pêssego", "Rafa", pt);
    assert.equal(pt_.byline, "de Rafa");
    assert.equal(pt_.entries[1]?.label, "Salvar nos meus visuais");
    assert.equal(communityLookMenu("Peach", null).byline, null);
  });

  test("Save to My Looks keeps an unpublished copy under its name, with an id of its own", () => {
    const row = communityLookRow({
      id: "g1",
      name: "Peach",
      snapshot: writeLookSnapshot(lookSnapshot(tunedPhone)),
      author: { name: "Rafa", photoUrl: null },
    });
    const copy = lookCopy(row, "mine-1", 99);
    assert.deepEqual(copy, {
      id: "mine-1",
      name: "Peach",
      snapshot: row.snapshot,
      published: false,
      updatedAt: 99,
    });
  });
});

describe("renaming and deleting a Look", () => {
  const rows: LookRow[] = ["a", "b", "c"].map((id, i) => ({
    id,
    name: id.toUpperCase(),
    snapshot: writeLookSnapshot(lookSnapshot(tunedPhone)),
    published: i === 1,
    updatedAt: i,
  }));

  test("renaming changes only its name and stamps it", () => {
    const after = renamedLooks(rows, "b", "Bee", 50);
    assert.deepEqual(after[1], { ...rows[1], name: "Bee", updatedAt: 50 });
    assert.equal(after[0], rows[0]);
    assert.equal(after[2], rows[2]);
  });

  test("Undo after Delete puts the row back where it was, published included", () => {
    const deleted = rows.filter((row) => row.id !== "b");
    assert.deepEqual(restoredLooks(deleted, rows[1]!, 1), rows);
    // Past the end, at the end; already back, unchanged.
    assert.deepEqual(restoredLooks(deleted, rows[1]!, 9).at(-1), rows[1]);
    assert.equal(restoredLooks(rows, rows[1]!, 1), rows);
  });
});

describe("a Look's author as the gallery shows it", () => {
  test("the Publish card draws the account as the gallery will: its name and photo, never its email", () => {
    const named = { email: "ana@example.com", name: "Ana", photoUrl: "https://photo/ana" };
    assert.deepEqual(lookAuthor(named), { name: "Ana", photoUrl: "https://photo/ana" });
    assert.equal(lookAuthorLine(lookAuthor(named)), "Ana");
  });

  test("a nameless account shows no name, as a nameless author's card in Community Looks does", () => {
    const nameless = { email: "ana@example.com", name: null, photoUrl: null };
    assert.deepEqual(lookAuthor(nameless), { name: null, photoUrl: null });
    assert.equal(lookAuthorLine(lookAuthor(nameless)), "");
    assert.equal(lookAuthorLine({ name: null, photoUrl: "https://photo/x" }), "");
  });
});

describe("a Look and the custom colour at the top of pages (#1866)", () => {
  const topped = chooseCustomInk(tuned, "topDark", "#ff8800");
  const phone: StoredAppearance = { ...tunedPhone, theme: JSON.stringify(topped) };

  test("keeps both modes' colours, and Custom colour as Primary colour for an older Wave", () => {
    const snapshot = lookSnapshot(phone);
    assert.equal(snapshot.pageGradient, "primary");
    const stored = lookStoredSettings(snapshot, phone.theme);
    assert.equal(stored.pageGradient, "primary");
    assert.equal(pageTopCustomColour(readThemeChoice(stored.theme ?? null), "dark"), "#ff8800");
    assert.ok(lookMatches(snapshot, phone));
  });

  test("reads Custom colour written as custom too", () => {
    const snapshot = readLookSnapshot(JSON.stringify({ pageGradient: "custom" }));
    assert.deepEqual(lookStoredSettings(snapshot, null), {
      pageGradient: "primary",
      nowPlayingColours: "on",
    });
  });

  test("a top colour that differs is Colour at the Top, not Theme", () => {
    assert.deepEqual(lookDifferences(lookSnapshot(phone), lookSnapshot(tunedPhone)), [
      "pageGradient",
    ]);
    assert.ok(!lookMatches(lookSnapshot(phone), tunedPhone));
  });

  test("a Look saved before them shows its primary colour at the top, as its mini screen does", () => {
    const older = { ...lookSnapshot(tunedPhone), theme: JSON.parse(JSON.stringify(tuned)) };
    for (const field of [
      "topLight",
      "topDark",
      "customTopLight",
      "customTopDark",
      "savedTopLight",
      "savedTopDark",
      "unsavedTopLight",
      "unsavedTopDark",
    ])
      delete (older.theme as Record<string, unknown>)[field];
    assert.ok(!lookMatches(older, phone));
    const applied = readThemeChoice(lookStoredSettings(older, phone.theme).theme ?? null);
    assert.equal(pageTopCustomColour(applied, "dark"), null);
    assert.equal(pageTopCustomColour(applied, "light"), null);
    // This phone's own colour stays on the custom swatch, to pick again.
    assert.equal(applied.customTopDark, "#ff8800");
    assert.ok(lookMatches(older, { ...phone, theme: JSON.stringify(applied) }));
  });
});
