import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  LAUNCHER_ICONS,
  checkLookName,
  chooseCustomInk,
  chooseThemeSwatch,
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
  glass: writeGlassSettings({ blur: 48, refraction: 0, tint: 50, rim: 200 }),
  icon: LAUNCHER_ICONS[3]!.id,
};

/** A phone as shipped: nothing stored but the icon. */
const shippedPhone: StoredAppearance = {
  appearance: null,
  theme: null,
  pageGradient: null,
  glass: null,
  icon: LAUNCHER_ICONS[0]!.id,
};

describe("a Look's snapshot", () => {
  test("keeps every Appearance option, which applies back as it was stored", () => {
    const snapshot = readLookSnapshot(writeLookSnapshot(lookSnapshot(tunedPhone)));
    const stored = lookStoredSettings(snapshot);
    assert.equal(readAppearance(stored.appearance ?? null), "dark");
    assert.ok(sameThemeChoice(readThemeChoice(stored.theme ?? null), tuned));
    assert.equal(readPageGradient(stored.pageGradient ?? null), "primary");
    assert.deepEqual(readGlassSettings(stored.glass ?? null), {
      blur: 48,
      refraction: 0,
      tint: 50,
      rim: 200,
    });
    assert.equal(stored.icon, LAUNCHER_ICONS[3]!.id);
  });

  test("of a phone as shipped holds the defaults, so applying it resets a tuned phone", () => {
    const stored = lookStoredSettings(lookSnapshot(shippedPhone));
    // System and Off are what nothing stored reads as.
    assert.equal(stored.appearance, null);
    assert.ok(sameThemeChoice(readThemeChoice(stored.theme ?? null), DEFAULT_THEME_CHOICE));
    assert.equal(stored.pageGradient, null);
    assert.ok(lookMatches(lookSnapshot(shippedPhone), shippedPhone));
    assert.ok(!lookMatches(lookSnapshot(shippedPhone), tunedPhone));
  });

  test("missing a field leaves that option as it is", () => {
    const snapshot = readLookSnapshot(JSON.stringify({ appearance: "light" }));
    assert.deepEqual(lookStoredSettings(snapshot), { appearance: "light" });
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
    assert.deepEqual(lookStoredSettings(snapshot), { pageGradient: "on" });
  });

  test("that isn't JSON holds nothing", () => {
    assert.deepEqual(lookStoredSettings(readLookSnapshot("{oops")), {});
  });

  test("keeps theme fields a newer Wave added, for that Wave to read", () => {
    const theme = JSON.stringify({ ...tuned, customLight: "#102030" });
    const stored = lookStoredSettings(lookSnapshot({ ...tunedPhone, theme }));
    assert.equal(JSON.parse(stored.theme ?? "{}").customLight, "#102030");
  });
});

describe("whether the current Appearance matches a Look", () => {
  test("matches the phone it was taken on", () => {
    assert.ok(lookMatches(lookSnapshot(tunedPhone), tunedPhone));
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
    assert.deepEqual(lookPublishOffer(rows, "look-0", { signedIn: false, noticeSeen: true }), {
      kind: "signIn",
    });
  });

  test("before the first publish, it says the Look shows the account's Google name and photo", () => {
    const rows = looksOf(0, 1);
    const offer = lookPublishOffer(rows, "look-0", { signedIn: true, noticeSeen: false });
    assert.equal(offer.kind, "notice");
    if (offer.kind !== "notice") return;
    assert.match(offer.question.message, /Google name and photo/);
    assert.equal(offer.question.action.label, "Publish");
    const inPortuguese = lookPublishOffer(
      rows,
      "look-0",
      { signedIn: true, noticeSeen: false },
      pt,
    );
    assert.equal(inPortuguese.kind === "notice" && inPortuguese.question.action.label, "Publicar");
    assert.deepEqual(lookPublishOffer(rows, "look-0", { signedIn: true, noticeSeen: true }), {
      kind: "publish",
    });
  });

  test(`at most ${LOOKS_PUBLISHED_MAX} per account: the 21st says so`, () => {
    assert.equal(LOOKS_PUBLISHED_MAX, 20);
    const nineteen = looksOf(19, 21);
    assert.deepEqual(lookPublishOffer(nineteen, "look-19", { signedIn: true, noticeSeen: true }), {
      kind: "publish",
    });
    const twenty = publishedLooks(nineteen, "look-19", true);
    const refused = lookPublishOffer(twenty, "look-20", { signedIn: true, noticeSeen: true });
    assert.equal(refused.kind, "limit");
    if (refused.kind !== "limit") return;
    assert.match(refused.alert.message, /20 published Looks/);
    // Unpublishing one makes room.
    const nineteenAgain = publishedLooks(twenty, "look-0", false);
    assert.equal(
      lookPublishOffer(nineteenAgain, "look-20", { signedIn: true, noticeSeen: true }).kind,
      "publish",
    );
  });

  test("a published Look offers Unpublish, even past the limit or signed out", () => {
    const rows = looksOf(21, 21);
    assert.deepEqual(lookPublishOffer(rows, "look-20", { signedIn: false, noticeSeen: false }), {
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

  test("names each group that changed: Mode, Theme, Colour at the Top, Glass, then Icon", () => {
    assert.deepEqual(
      lookDifferences(
        saved,
        now({
          icon: LAUNCHER_ICONS[0]!.id,
          glass: writeGlassSettings({ blur: 12, refraction: 0, tint: 50, rim: 200 }),
          pageGradient: "off",
          theme: null,
          appearance: "light",
        }),
      ),
      ["mode", "theme", "pageGradient", "glass", "icon"],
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
