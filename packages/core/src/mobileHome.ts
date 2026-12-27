import { en, type Catalogue } from "./catalogueEn.ts";
import {
  HOME_SECTIONS,
  editHomeArrangement,
  homeSectionTitle,
  parseHomeArrangement,
  type HomeArrangement,
  type HomeArrangementEdit,
  type HomeSectionId,
} from "./homeSections.ts";
import { readStoredRecord } from "./storedJson.ts";

/** The Library and desktop can still draw individual ranking and Favorites shelves. */
const group = (id: HomeSectionId): HomeSectionId => {
  switch (id) {
    case "favorites":
    case "most-played-albums":
    case "most-played-artists":
      return "most-played";
    case "other-orbits":
      return "in-your-orbit";
    case "new-releases":
    case "made-for-you":
    case "from-your-library":
      return "artist-mixes";
    default:
      return id;
  }
};
const onPhone = (id: HomeSectionId) =>
  id !== "recently-added" && id !== "recently-played" && id !== "community-playlists";
const grouped = (ids: readonly HomeSectionId[]) => [...new Set(ids.filter(onPhone).map(group))];
// Fresh installs keep the mixes below Magic Queue. Saved layouts use the first visible source.
const catalogue = HOME_SECTIONS.map(({ id }) => id).filter((id) => onPhone(id) && group(id) === id);

export interface MobileHome extends HomeArrangement {
  /** Sections added since this particular Home was arranged, until explicitly added. */
  readonly newSections?: readonly HomeSectionId[];
  /** The first previously visible shelf supplies the initial tab on upgrade. */
  readonly firstSources?: readonly HomeSectionId[];
}

const layout = (sections: readonly HomeSectionId[], current: MobileHome): MobileHome => ({
  ...current,
  sections,
  discoverRows: (["magic-queue", "artist-mixes"] as const).filter(
    (id) => sections.includes(id) || (id === "artist-mixes" && sections.includes("most-played")),
  ),
});

export const mobileHomeHidden = (home: HomeArrangement) =>
  catalogue.filter((id) => !home.sections.includes(id));

export function mobileHomeSectionTitle(id: HomeSectionId, strings: Catalogue = en) {
  switch (id) {
    case "artist-mixes":
      return strings.home.mixesAndPlaylists;
    case "in-your-orbit":
      return strings.home.orbits;
    case "made-for-you":
      return strings.home.playlists;
    default:
      return homeSectionTitle(id, strings);
  }
}

/** Preserve Discover's migration rules without silently showing newer sections. */
export function parseMobileHome(stored: string | null): MobileHome {
  const record = readStoredRecord(stored);
  if (!Array.isArray(record.shown)) return layout(catalogue, parseHomeArrangement(null));
  const known = new Set([...record.shown, ...(Array.isArray(record.hidden) ? record.hidden : [])]);
  if (known.has("discover")) {
    known.add("magic-queue");
    known.add("artist-mixes");
  }
  if (known.has("listening-overview")) known.add("stats");
  const previous = parseHomeArrangement(stored).sections.filter((id) => known.has(id));
  const sections = grouped(previous);
  const firstSources = sections.flatMap((id) => {
    const first = previous.find((source) => group(source) === id);
    return first && first !== id ? [first] : [];
  });
  const unseen = catalogue.filter(
    (id) => !HOME_SECTIONS.some((section) => group(section.id) === id && known.has(section.id)),
  );
  return layout(sections, { sections, discoverRows: [], newSections: unseen, firstSources });
}

/** Keep newly offered sections absent from the stored ids until the user chooses them. */
export function storedMobileHome(home: MobileHome): string {
  return JSON.stringify({
    shown: home.sections
      .filter(onPhone)
      .map((id) => home.firstSources?.find((source) => group(source) === id) ?? id),
    hidden: mobileHomeHidden(home).filter((id) => !home.newSections?.includes(id)),
  });
}

export function editMobileHome(home: MobileHome, edit: HomeArrangementEdit): MobileHome {
  if ("add" in edit && !onPhone(edit.add)) return home;
  const change =
    "add" in edit
      ? { add: group(edit.add) }
      : "remove" in edit
        ? { remove: group(edit.remove) }
        : edit;
  const { sections } = editHomeArrangement(home, change);
  return layout(sections, {
    ...home,
    newSections: (home.newSections ?? []).filter((id) => !sections.includes(id)),
  });
}

export const shortHomeArrangement = (home: MobileHome): MobileHome => {
  const sections: HomeSectionId[] = [
    "artist-mixes",
    "dj",
    "magic-queue",
    "in-your-orbit",
    "most-played",
  ];
  return layout(sections, {
    ...home,
    firstSources: sections.flatMap(
      (id) => home.firstSources?.filter((source) => group(source) === id) ?? [],
    ),
    newSections: (home.newSections ?? []).filter((id) => !sections.includes(id)),
  });
};
