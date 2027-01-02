/**
 * Looks (docs/spec.md, "Looks"): a named copy of every Settings › Appearance
 * option, saved on this phone and applied later. A Look is a snapshot of the
 * options as the key-value store holds them, so each one applies through its
 * own setting. The theme choice is kept as its stored record, read only
 * through the theme's own readers, so a newer theme's fields come through.
 */

import type { AlertSpec } from "./alert.ts";
import { en, type Catalogue } from "./catalogueEn.ts";
import { APPEARANCES, readAppearance, storedAppearance } from "./appearance.ts";
import { readGlassSettings, writeGlassSettings, type GlassSettings } from "./glassSettings.ts";
import {
  launcherIconById,
  launcherIconFor,
  type LauncherBehaviour,
  type LauncherIcon,
  type LauncherIconSwitch,
} from "./launcherIcon.ts";
import { readPageGradient, storedPageGradient, type PageGradientMode } from "./pageGradient.ts";
import { isRecord, readStoredRecord } from "./storedJson.ts";
import {
  lookThemeRecord,
  readThemeChoice,
  samePageTopColours,
  sameThemeColours,
} from "./themeChoice.ts";
import type { WaveAccount } from "./waveAccount.ts";

/**
 * The Appearance options as this phone stores them: each setting's stored
 * value (null when nothing is, its default) and the launcher icon's id.
 */
export interface StoredAppearance {
  /** `settings.appearance`. */
  readonly appearance: string | null;
  /** `settings.theme`: the theme choice, opaque here. */
  readonly theme: string | null;
  /** `settings.pageGradient`: Colour at the Top of Pages. */
  readonly pageGradient: string | null;
  /** `settings.nowPlayingColours`: the player background, independent of page tops. */
  readonly nowPlayingColours: string | null;
  /** `settings.glass`. */
  readonly glass: string | null;
  /** This phone's launcher icon id (`settings.launcherIcon`). */
  readonly icon: string | null;
}

/** A Look's options as JSON: the fields it holds, any it doesn't know kept as they came. */
export type LookSnapshot = Readonly<Record<string, unknown>>;

/** The snapshot of the Appearance as this phone stores it. */
export const lookSnapshot = (current: StoredAppearance): LookSnapshot => {
  const theme = readStoredRecord(current.theme);
  const glass: GlassSettings = readGlassSettings(current.glass);
  return {
    appearance: readAppearance(current.appearance),
    // The stored record as it is; nothing stored is the default choice.
    theme: Object.keys(theme).length > 0 ? theme : { ...readThemeChoice(null) },
    pageGradient: snapshotPageGradient(readPageGradient(current.pageGradient)),
    nowPlayingColours: current.nowPlayingColours === "on",
    glass: readStoredRecord(writeGlassSettings(glass)),
    ...(current.icon === null ? {} : { icon: current.icon }),
  };
};

/**
 * Colour at the Top of Pages as a snapshot holds it: the mode's id, but "primary" for Custom
 * colour, as Primary colour was before #1866, so a Wave from before it applies the nearest it knows.
 */
const snapshotPageGradient = (mode: PageGradientMode): string =>
  mode === "custom" ? "primary" : mode;

/** The mode a snapshot holds ("custom" read too), or undefined for none it can read. */
const readSnapshotPageGradient = (value: unknown): PageGradientMode | undefined =>
  value === "off"
    ? "off"
    : value === "cover" || value === "custom" || value === "primary"
      ? readPageGradient(value)
      : undefined;

/** A snapshot from its stored JSON; anything but an object holds nothing. */
export const readLookSnapshot = (stored: string): LookSnapshot => readStoredRecord(stored);

/** A snapshot as stored in a Look's row. */
export const writeLookSnapshot = (snapshot: LookSnapshot): string => JSON.stringify(snapshot);

/**
 * What applying the Look stores for each option it holds, as the settings
 * store it, over this phone's stored theme [currentTheme]: the saved colours
 * stay this phone's, whoever's Look it is. An option it doesn't hold, or holds
 * as something this Wave can't read, is left out, so applying leaves it as it is.
 */
export const lookStoredSettings = (
  snapshot: LookSnapshot,
  currentTheme: string | null,
): Partial<StoredAppearance> => {
  const stored: { -readonly [K in keyof StoredAppearance]?: StoredAppearance[K] } = {};
  const appearance = APPEARANCES.find(({ id }) => id === snapshot.appearance)?.id;
  if (appearance !== undefined) stored.appearance = storedAppearance(appearance);
  if (isRecord(snapshot.theme))
    stored.theme = JSON.stringify(lookThemeRecord(snapshot.theme, readThemeChoice(currentTheme)));
  const gradient = readSnapshotPageGradient(snapshot.pageGradient);
  if (gradient !== undefined) stored.pageGradient = storedPageGradient(gradient);
  if (typeof snapshot.nowPlayingColours === "boolean")
    stored.nowPlayingColours = snapshot.nowPlayingColours ? "on" : "off";
  // Before #3001 the page tint also chose the player's background.
  else if (snapshot.nowPlayingColours === undefined && gradient !== undefined)
    stored.nowPlayingColours = gradient === "off" ? "off" : "on";
  if (isRecord(snapshot.glass))
    stored.glass = writeGlassSettings(readGlassSettings(JSON.stringify(snapshot.glass)));
  const icon = launcherIconById(snapshot.icon);
  if (icon !== undefined) stored.icon = icon.id;
  return stored;
};

const sameGlass = (a: GlassSettings, b: GlassSettings): boolean =>
  a.blur === b.blur && a.refraction === b.refraction && a.tint === b.tint && a.rim === b.rim;

/**
 * A group of Appearance options a Look holds, as the Changed notice names it: Mode, Theme,
 * Colour at the Top, Now Playing, Glass and Icon, in that order (`LOOK_GROUPS`).
 */
export type LookGroup = "mode" | "theme" | "pageGradient" | "nowPlayingColours" | "glass" | "icon";

/** The groups in the order the Changed notice names them. */
export const LOOK_GROUPS: readonly LookGroup[] = [
  "mode",
  "theme",
  "pageGradient",
  "nowPlayingColours",
  "glass",
  "icon",
];

/** The groups the Look holds that the Appearance [current] holds differently, in `LOOK_GROUPS` order. */
const differingGroups = (snapshot: LookSnapshot, current: StoredAppearance): LookGroup[] => {
  const look = lookStoredSettings(snapshot, current.theme);
  const theme = readThemeChoice(current.theme);
  const shown = look.theme === undefined ? null : readThemeChoice(look.theme);
  const differs: Record<LookGroup, boolean> = {
    mode:
      look.appearance !== undefined &&
      readAppearance(look.appearance) !== readAppearance(current.appearance),
    theme: shown !== null && !sameThemeColours(shown, theme),
    // The mode, and the colours Custom colour takes, which the theme record holds.
    pageGradient:
      (look.pageGradient !== undefined &&
        readPageGradient(look.pageGradient) !== readPageGradient(current.pageGradient)) ||
      (shown !== null && !samePageTopColours(shown, theme)),
    nowPlayingColours:
      look.nowPlayingColours !== undefined &&
      (look.nowPlayingColours === "on") !== (current.nowPlayingColours === "on"),
    glass:
      look.glass !== undefined &&
      !sameGlass(readGlassSettings(look.glass), readGlassSettings(current.glass)),
    // A saved Look can still hold the icon kept when its colours were picked.
    // Accept both that original state and the matching icon offered on Apply.
    icon:
      look.icon !== undefined &&
      look.icon !== current.icon &&
      (shown === null || launcherIconFor(shown).id !== current.icon),
  };
  return LOOK_GROUPS.filter((group) => differs[group]);
};

/**
 * Whether the Appearance now is what applying the Look would give: every
 * option it holds as it is now. The options it doesn't hold don't count.
 */
export const lookMatches = (snapshot: LookSnapshot, current: StoredAppearance): boolean =>
  differingGroups(snapshot, current).length === 0;

/**
 * What differs between a saved Look's snapshot and the snapshot of the Appearance [now], by
 * group in `LOOK_GROUPS` order. A group the saved Look doesn't hold never differs.
 */
export const lookDifferences = (saved: LookSnapshot, now: LookSnapshot): readonly LookGroup[] => {
  const stored = lookStoredSettings(now, isRecord(now.theme) ? JSON.stringify(now.theme) : null);
  return differingGroups(saved, {
    appearance: stored.appearance ?? null,
    theme: stored.theme ?? null,
    pageGradient: stored.pageGradient ?? null,
    nowPlayingColours: stored.nowPlayingColours ?? null,
    glass: stored.glass ?? null,
    icon: stored.icon ?? null,
  });
};

/**
 * Whether applying the Look switches this phone's launcher icon, and the
 * question to ask first (the theme's own: No keeps the icon and applies the
 * rest, dismissal applies nothing). Null when the Look holds no icon or holds
 * this one.
 */
export const lookIconSwitch = (
  from: LauncherIcon,
  snapshot: LookSnapshot,
  launcher: LauncherBehaviour,
  { settings: { launcherIcon: text } }: Catalogue = en,
): LauncherIconSwitch | null => {
  const icon = launcherIconById(lookStoredSettings(snapshot, null).icon);
  if (icon === undefined || icon.id === from.id) return null;
  return {
    icon,
    warning: {
      title: text.title,
      message: launcher.dropsHomeScreenIcon ? text.dropsFromHomeScreen : text.message,
      action: { label: text.yes },
      alternativeLabel: text.no,
    },
  };
};

/** The longest Look name, in characters. */
export const LOOK_NAME_MAX = 40;

export type LookNameCheck =
  | { readonly ok: true; readonly name: string }
  | { readonly ok: false; readonly problem: "empty" | "tooLong" };

/** Checks a Look name as typed: required and at most `LOOK_NAME_MAX` characters once trimmed. */
export const checkLookName = (input: string): LookNameCheck => {
  const name = input.trim();
  if (name === "") return { ok: false, problem: "empty" };
  if ([...name].length > LOOK_NAME_MAX) return { ok: false, problem: "tooLong" };
  return { ok: true, name };
};

/**
 * The name the Save sheet suggests: "Look N" (pt-BR "Visual N"), N one past how many Looks
 * there are, counting on while a Look already has that name (ignoring case and the space
 * around it).
 */
export const suggestedLookName = (
  rows: readonly { readonly name: string }[],
  { looks: text }: Catalogue = en,
): string => {
  const taken = new Set(rows.map((row) => row.name.trim().toLocaleLowerCase()));
  let number = rows.length + 1;
  while (taken.has(text.suggestedName(number).toLocaleLowerCase())) number += 1;
  return text.suggestedName(number);
};

/** A saved Look, in the row shape the Wave account will sync. */
export interface LookRow {
  readonly id: string;
  readonly name: string;
  /** The snapshot's JSON (`writeLookSnapshot`). */
  readonly snapshot: string;
  readonly published: boolean;
  /** Milliseconds since the epoch. */
  readonly updatedAt: number;
}

const readLookRow = (value: unknown): LookRow | null =>
  isRecord(value) &&
  typeof value.id === "string" &&
  typeof value.name === "string" &&
  typeof value.snapshot === "string" &&
  typeof value.published === "boolean" &&
  typeof value.updatedAt === "number"
    ? {
        id: value.id,
        name: value.name,
        snapshot: value.snapshot,
        published: value.published,
        updatedAt: value.updatedAt,
      }
    : null;

/** The Looks kept on this phone, in the order saved; a row that can't be read is skipped. */
export const readLookRows = (stored: string | null): readonly LookRow[] => {
  if (stored === null) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(stored);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  return raw.map(readLookRow).filter((row) => row !== null);
};

/** The Looks as stored on this phone. */
export const writeLookRows = (rows: readonly LookRow[]): string => JSON.stringify(rows);

/**
 * What Save offers: a new Look, or, once an option has changed since one of
 * your own Looks was applied, the question "Update <name>" (the action) or
 * "Save as New" (the alternative; it asks for a name). [applied] is the id of
 * the Look last applied or saved on this phone.
 */
export type LookSaveOffer =
  | { readonly kind: "new" }
  | {
      readonly kind: "updateOrNew";
      readonly look: LookRow;
      readonly question: AlertSpec & { readonly action: NonNullable<AlertSpec["action"]> };
    };

export const lookSaveOffer = (
  applied: string | null,
  rows: readonly LookRow[],
  current: StoredAppearance,
  { looks: text }: Catalogue = en,
): LookSaveOffer => {
  const look = rows.find((row) => row.id === applied);
  if (look === undefined || lookMatches(readLookSnapshot(look.snapshot), current))
    return { kind: "new" };
  return {
    kind: "updateOrNew",
    look,
    question: {
      title: text.saveTitle,
      message: text.updateQuestion(look.name),
      action: { label: text.update(look.name) },
      alternativeLabel: text.saveAsNew,
    },
  };
};

/**
 * The notice under Your Looks while this phone's applied Look of yours ([applied], one of [rows])
 * no longer matches the Appearance (its card says Changed): its heading, the line naming what
 * differs (`LOOK_GROUPS` order), Update's label, and for a published Look the footnote that
 * Update changes it in Community Looks too. Null while there is none to show.
 */
export interface LookChangedNotice {
  readonly look: LookRow;
  readonly heading: string;
  readonly differences: string;
  readonly update: string;
  readonly footnote: string | null;
}

export const lookChangedNotice = (
  applied: string | null,
  rows: readonly LookRow[],
  current: StoredAppearance,
  { looks: text }: Catalogue = en,
): LookChangedNotice | null => {
  const look = rows.find((row) => row.id === applied);
  if (look === undefined) return null;
  const groups = differingGroups(readLookSnapshot(look.snapshot), current);
  if (groups.length === 0) return null;
  return {
    look,
    heading: text.youChanged(look.name),
    differences: text.differs(groups.map((group) => text.groups[group])),
    update: text.update(look.name),
    footnote: look.published ? text.alsoInCommunity : null,
  };
};

/**
 * The id of the Look that carries the check: the one last applied or saved
 * on this phone, while the Appearance still matches it. A change takes the
 * check away and changing back brings it back.
 */
export const checkedLook = (
  applied: string | null,
  rows: readonly LookRow[],
  current: StoredAppearance,
): string | null => {
  const look = rows.find((row) => row.id === applied);
  return look !== undefined && lookMatches(readLookSnapshot(look.snapshot), current)
    ? look.id
    : null;
};

/**
 * What a card of yours says under its name: `applied` (the check) while the Appearance matches
 * it, `changed` when it is this phone's applied Look and no longer matches, `published` when
 * neither and it is published, else `none`.
 */
export type LookCardState = "applied" | "changed" | "published" | "none";

/** One card of Your Looks: the Look, its line, and whether it wears the published badge. */
export interface YourLookCard {
  readonly look: LookRow;
  readonly state: LookCardState;
  /** Published: a globe on the mini screen, whatever the line says. */
  readonly badge: boolean;
}

/** The Your Looks row: whether the Current card leads it, then your Looks in the order saved. */
export interface YourLooksRow {
  /** The Appearance matches none of your Looks: a Current card offers to save it. */
  readonly current: boolean;
  readonly cards: readonly YourLookCard[];
}

/**
 * The Your Looks row for the Appearance kept now. [applied] is the id of the Look last applied or
 * saved on this phone (`looks.applied`). At most one card says Applied: the applied Look while it
 * matches, else the first of yours that matches.
 */
export const yourLooksRow = (
  applied: string | null,
  rows: readonly LookRow[],
  current: StoredAppearance,
): YourLooksRow => {
  const matching = rows.filter((row) => lookMatches(readLookSnapshot(row.snapshot), current));
  const shown = matching.find((row) => row.id === applied) ?? matching[0];
  return {
    current: shown === undefined,
    cards: rows.map((look) => ({
      look,
      state:
        look === shown
          ? "applied"
          : look.id === applied && !matching.includes(look)
            ? "changed"
            : look.published
              ? "published"
              : "none",
      badge: look.published,
    })),
  };
};

/** A card's state line in words, or null for none. */
const cardStateText = (state: LookCardState, text: Catalogue["looks"]): string | null =>
  state === "applied"
    ? text.applied
    : state === "changed"
      ? text.changed
      : state === "published"
        ? text.publishedState
        : null;

/** What TalkBack reads after a card's name: its state line, then Published when only the badge shows it; null for neither. */
export const lookCardSpoken = (
  state: LookCardState,
  badge: boolean,
  { looks: text }: Catalogue = en,
): string | null => {
  const line = cardStateText(state, text);
  const parts = [line, badge && state !== "published" ? text.publishedState : null].filter(
    (part) => part !== null,
  );
  return parts.length === 0 ? null : parts.join(", ");
};

/** [look] holding the Appearance as it is now: same id, name and published, a new snapshot. */
export const updatedLook = (look: LookRow, current: StoredAppearance, now: number): LookRow => ({
  ...look,
  snapshot: writeLookSnapshot(lookSnapshot(current)),
  updatedAt: now,
});

/** The most Looks one Wave account may have published at once; the service refuses past it too. */
export const LOOKS_PUBLISHED_MAX = 20;

/** [rows] with the Look [id] published or not; the same rows when it already is. */
export const publishedLooks = (
  rows: readonly LookRow[],
  id: string,
  published: boolean,
): readonly LookRow[] =>
  rows.some((row) => row.id === id && row.published !== published)
    ? rows.map((row) => (row.id === id ? { ...row, published } : row))
    : rows;

/**
 * What Publish does for the Look [id]: Unpublish when it is published; else signed out, a
 * sign-in first; else the Publish sheet (#1838): its heading, the note that anyone using Wave
 * can find and apply it with the account's Google name and photo, and how many of the account's
 * Looks are published. At `LOOKS_PUBLISHED_MAX` it refuses ([allowed] false) and its line says
 * to unpublish one first.
 */
export type LookPublishOffer =
  | { readonly kind: "unpublish" }
  | { readonly kind: "signIn" }
  | {
      readonly kind: "sheet";
      readonly heading: string;
      readonly notice: string;
      readonly published: number;
      readonly line: string;
      readonly allowed: boolean;
    };

export const lookPublishOffer = (
  rows: readonly LookRow[],
  id: string,
  { signedIn }: { readonly signedIn: boolean },
  { looks: text }: Catalogue = en,
): LookPublishOffer => {
  const look = rows.find((row) => row.id === id);
  if (look?.published === true) return { kind: "unpublish" };
  if (!signedIn) return { kind: "signIn" };
  const published = publishedCount(rows);
  const allowed = published < LOOKS_PUBLISHED_MAX;
  return {
    kind: "sheet",
    heading: text.publishLook(look?.name ?? ""),
    notice: text.publishNotice,
    published,
    line: allowed
      ? text.publishedCount(published, LOOKS_PUBLISHED_MAX)
      : text.publishLimit(LOOKS_PUBLISHED_MAX),
    allowed,
  };
};

const publishedCount = (rows: readonly LookRow[]): number =>
  rows.filter((row) => row.published).length;

/** What a Look's menu can do (#1838); a community Look's offers `apply` and `saveCopy`. */
export type LookMenuAction =
  "apply" | "update" | "rename" | "publish" | "unpublish" | "delete" | "saveCopy";

/** One entry of a Look's menu: its label, a short detail on its right, and whether it deletes. */
export interface LookMenuEntry {
  readonly action: LookMenuAction;
  readonly label: string;
  readonly detail: string | null;
  readonly destructive: boolean;
}

/** Your Look's menu: the Look, its card state for the heading, and its entries in order. */
export interface YourLookMenu {
  readonly look: LookRow;
  readonly state: LookCardState;
  /** The heading's state word (Applied, Changed, Published), or null for none. */
  readonly stateText: string | null;
  readonly badge: boolean;
  readonly entries: readonly LookMenuEntry[];
}

const entry = (
  action: LookMenuAction,
  label: string,
  detail: string | null = null,
): LookMenuEntry => ({ action, label, detail, destructive: action === "delete" });

/**
 * The menu of your Look [id] (long-press its card, or the preview bar's •••): Apply; Update with
 * Current Appearance only while the Appearance differs from it; Rename; Publish or Unpublish with
 * "N of 20 published" when [publishing] (a build with a Wave account); then Delete. Null when [id]
 * isn't one of yours.
 */
export const yourLookMenu = (
  id: string,
  applied: string | null,
  rows: readonly LookRow[],
  current: StoredAppearance,
  { publishing }: { readonly publishing: boolean },
  catalogue: Catalogue = en,
): YourLookMenu | null => {
  const card = yourLooksRow(applied, rows, current).cards.find((each) => each.look.id === id);
  if (card === undefined) return null;
  const { look, state, badge } = card;
  const text = catalogue.looks;
  const differs = !lookMatches(readLookSnapshot(look.snapshot), current);
  const count = text.publishedCount(publishedCount(rows), LOOKS_PUBLISHED_MAX);
  return {
    look,
    state,
    stateText: cardStateText(state, text),
    badge,
    entries: [
      entry("apply", text.apply),
      ...(differs ? [entry("update", text.updateWithCurrent)] : []),
      entry("rename", text.rename),
      ...(publishing
        ? [
            look.published
              ? entry("unpublish", text.unpublish, count)
              : entry("publish", text.publish, count),
          ]
        : []),
      entry("delete", text.delete),
    ],
  };
};

/** A community Look's menu: its name, "by <author>" (null without one), Apply and Save to My Looks. */
export interface CommunityLookMenu {
  readonly name: string;
  readonly byline: string | null;
  readonly entries: readonly LookMenuEntry[];
}

export const communityLookMenu = (
  name: string,
  author: string | null,
  { looks: text }: Catalogue = en,
): CommunityLookMenu => ({
  name,
  byline: author === null ? null : text.byAuthor(author),
  entries: [entry("apply", text.apply), entry("saveCopy", text.saveCopy)],
});

/** Save to My Looks: a Look of yours, [id], holding [look]'s name and options, never published. */
export const lookCopy = (look: LookRow, id: string, now: number): LookRow => ({
  id,
  name: look.name,
  snapshot: look.snapshot,
  published: false,
  updatedAt: now,
});

/** [rows] with the Look [id] called [name], stamped [now] so it syncs. */
export const renamedLooks = (
  rows: readonly LookRow[],
  id: string,
  name: string,
  now: number,
): readonly LookRow[] =>
  rows.map((row) => (row.id === id ? { ...row, name, updatedAt: now } : row));

/** Undo after Delete: [rows] with [look] back at [index] as it was; the same rows when it's there. */
export const restoredLooks = (
  rows: readonly LookRow[],
  look: LookRow,
  index: number,
): readonly LookRow[] =>
  rows.some((row) => row.id === look.id)
    ? rows
    : [...rows.slice(0, index), look, ...rows.slice(index)];

/**
 * How the community gallery is sorted: `popular` by how many different people applied each
 * Look, then newest; `new` by the newest change.
 */
export type LookGallerySort = "popular" | "new";

/** The gallery's sorts, Popular first. */
export const LOOK_GALLERY_SORTS: readonly LookGallerySort[] = ["popular", "new"];

/** The sort a gallery request asks for: Popular when it names none, null when it names one there isn't. */
export const lookGallerySort = (asked: string | null): LookGallerySort | null =>
  asked === null ? "popular" : (LOOK_GALLERY_SORTS.find((sort) => sort === asked) ?? null);

/** The service's gallery route for one page: the first, or the one [cursor] names. */
export const lookGalleryPath = (sort: LookGallerySort, cursor: string | null): string =>
  `/v1/looks?sort=${sort}${cursor === null ? "" : `&cursor=${encodeURIComponent(cursor)}`}`;

/** A published Look as the gallery lists it: never its author's email or account. */
export interface GalleryLook {
  /** The gallery's own id for it, opaque. */
  readonly id: string;
  readonly name: string;
  /** The snapshot's JSON (`readLookSnapshot`). */
  readonly snapshot: string;
  readonly author: { readonly name: string | null; readonly photoUrl: string | null };
}

/** The author a Look published by [account] shows in the gallery: its name and photo, never its email. */
export const lookAuthor = (account: WaveAccount): GalleryLook["author"] => ({
  name: account.name,
  photoUrl: account.photoUrl,
});

/** The author line under a gallery card: the author's name, empty when it has none. */
export const lookAuthorLine = (author: GalleryLook["author"]): string => author.name ?? "";

/** One page of the gallery, and the cursor of the next (null on the last). */
export interface LookGalleryPage {
  readonly looks: readonly GalleryLook[];
  readonly next: string | null;
}

const textOrNull = (value: unknown): string | null | undefined =>
  value === null ? null : typeof value === "string" ? value : undefined;

const readGalleryLook = (value: unknown): GalleryLook | null => {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.name !== "string" ||
    typeof value.snapshot !== "string" ||
    !isRecord(value.author)
  )
    return null;
  const name = textOrNull(value.author.name);
  const photoUrl = textOrNull(value.author.photoUrl);
  if (name === undefined || photoUrl === undefined) return null;
  return {
    id: value.id,
    name: value.name,
    snapshot: value.snapshot,
    author: { name, photoUrl },
  };
};

/** A gallery page from the service's answer; null when it isn't one. A Look it can't read is skipped. */
export const readLookGalleryPage = (body: string): LookGalleryPage | null => {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return null;
  }
  if (!isRecord(raw) || !Array.isArray(raw.looks)) return null;
  const next = textOrNull(raw.next);
  return {
    looks: raw.looks.map(readGalleryLook).filter((look) => look !== null),
    next: next ?? null,
  };
};

/**
 * A community Look as a row to preview and apply like one's own: applying copies its options,
 * so the author's later changes never reach this phone. It is never saved or published here.
 */
export const communityLookRow = (look: GalleryLook): LookRow => ({
  id: `community:${look.id}`,
  name: look.name,
  snapshot: look.snapshot,
  published: false,
  updatedAt: 0,
});

/** Apply offers the Look's colours even if its creator kept an earlier icon (#3441). */
export const lookForApply = (look: LookRow): LookRow => {
  const snapshot = readLookSnapshot(look.snapshot);
  if (!isRecord(snapshot.theme)) return look;
  const icon = launcherIconFor(readThemeChoice(JSON.stringify(snapshot.theme))).id;
  return { ...look, snapshot: writeLookSnapshot({ ...snapshot, icon }) };
};

const COMMUNITY_PREFIX = "community:";

/** The gallery id of the community Look row [rowId] (`communityLookRow`); null for one's own Look. */
export const communityLookId = (rowId: string): string | null =>
  rowId.startsWith(COMMUNITY_PREFIX) && rowId.length > COMMUNITY_PREFIX.length
    ? rowId.slice(COMMUNITY_PREFIX.length)
    : null;

/**
 * Who tapped Apply on a community Look: the Wave account when signed in, else the random id
 * this phone keeps for it alone (`isLookApplierId`).
 */
export type LookApplier =
  | { readonly kind: "account"; readonly id: string }
  | { readonly kind: "phone"; readonly id: string };

/** Whether [id] can be a phone's applier id: 16 to 64 letters, digits, `_` or `-`. */
export const isLookApplierId = (id: unknown): id is string =>
  typeof id === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(id);

/**
 * The key an applier's applies count under. A Look's popularity is how many different keys
 * applied it, so one applier counts once however often it applies.
 */
export const lookApplierKey = (applier: LookApplier): string => `${applier.kind}:${applier.id}`;

/** Whether an apply of a Look by the account [authorAccountId] counts: never the author's own. */
export const lookApplyCounts = (applier: LookApplier, authorAccountId: string): boolean =>
  !(applier.kind === "account" && applier.id === authorAccountId);
