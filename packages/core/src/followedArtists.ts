import { showInStates, type BrazilState } from "./brazilStates.ts";
import { compareNames } from "./compareNames.ts";
import { compareStrings } from "./library.ts";
import { hash } from "./madeForYouDays.ts";
import { releaseTitle } from "./ytArtist.ts";
import { en, type Catalogue } from "./catalogueEn.ts";
import { deezerFollowArtists } from "./followArtistSearch.ts";
import { artistPhotoName } from "./artistPhoto.ts";

/** Where Settings › Followed artists keeps its switch; the account syncs it. */
export const FOLLOWED_ARTISTS_SETTING = "settings.followedArtists";

/** One follow across Library and online pages; namesakes share this name key. */
export const followArtistKey = artistPhotoName;

export type FollowLevel = "releases" | "shows";
export interface FollowedArtist {
  readonly key: string;
  readonly name: string;
  readonly level: FollowLevel;
  readonly followedAt: number;
  readonly deezerId: number | null;
  readonly ytBrowseId: string | null;
}

export interface FollowLevelEntry {
  readonly action: FollowLevel | "unfollow";
  readonly label: string;
  readonly checked: boolean;
}
/** What decides whether the shows level is offered: a signed-in Wave account and a country. */
interface ShowsOptions {
  readonly showsAvailable?: boolean;
  readonly country?: string;
}
/**
 * The one rule for the shows level, shared by the level card, the row icons
 * and their legend: offered with a signed-in Wave account and a country, and kept
 * for a follow already at shows (say, synced from another phone)
 * so its level never goes unseen or gets dropped by a tap.
 */
const offersShows = (level: FollowLevel | null, options: ShowsOptions): boolean =>
  level === "shows" || Boolean(options.showsAvailable && options.country);
/** The shows level's icon label, with the country when there is one. */
const showsIconLabel = (strings: Catalogue, country: string | undefined): string =>
  country ? strings.shows.newReleasesAndShowsIn(country) : strings.shows.newReleasesAndShows;

/** UI renders these choices without deciding which levels are available. */
export const followLevelEntries = (
  level: FollowLevel | null,
  options: ShowsOptions & {
    readonly strings?: Catalogue;
  } = {},
): readonly FollowLevelEntry[] => [
  {
    action: "releases",
    label: (options.strings ?? en).shows.releases,
    checked: level === "releases",
  },
  ...(offersShows(level, options)
    ? [
        {
          action: "shows" as const,
          label: (options.strings ?? en).shows.level,
          checked: level === "shows",
        },
      ]
    : []),
  ...(level === null
    ? []
    : [
        {
          action: "unfollow" as const,
          label: (options.strings ?? en).library.unfollow,
          checked: false,
        },
      ]),
];

/** One of Settings › Followed Artists' level icons on a row. */
export interface FollowLevelIcon {
  readonly action: FollowLevel | "unfollow";
  /** The active level's icon is filled; the others and Unfollow are outlined. */
  readonly filled: boolean;
  readonly accessibilityLabel: string;
}
/**
 * A row's level icons on Settings › Followed Artists: the disc (releases), the
 * ticket (shows) when the level card would offer shows, and Unfollow once
 * [level] isn't null.
 */
export const followLevelIcons = (
  level: FollowLevel | null,
  options: ShowsOptions & {
    readonly artist: string;
    readonly strings?: Catalogue;
  },
): readonly FollowLevelIcon[] => {
  const strings = options.strings ?? en;
  return followLevelEntries(level, options).map((entry) => ({
    action: entry.action,
    filled: entry.action === level,
    accessibilityLabel: strings.shows.iconFor(
      followLevelLabel(entry.action, strings, options.country),
      options.artist,
    ),
  }));
};
/** A Followed Artists row or menu choice, naming the country only when known. */
export const followLevelLabel = (
  action: FollowLevelEntry["action"],
  strings: Catalogue,
  country: string | undefined,
): string =>
  action === "releases"
    ? strings.shows.newReleases
    : action === "shows"
      ? showsIconLabel(strings, country)
      : strings.library.unfollow;
/** One line of the legend above Settings › Followed Artists' search. */
export interface FollowIconLegendLine {
  readonly action: FollowLevel | "unfollow";
  readonly label: string;
}
/**
 * What each level icon does: the ticket's line whenever a row can show the
 * ticket, that is when shows can be chosen or [followsAtShows] (some listed
 * follow is at shows).
 */
export const followIconLegend = (
  options: ShowsOptions & {
    readonly followsAtShows?: boolean;
    readonly strings?: Catalogue;
  } = {},
): readonly FollowIconLegendLine[] => {
  const strings = options.strings ?? en;
  const actions: readonly FollowIconLegendLine["action"][] = [
    "releases",
    ...(offersShows(options.followsAtShows ? "shows" : null, options) ? ["shows" as const] : []),
    "unfollow",
  ];
  return actions.map((action) => ({
    action,
    label: followLevelLabel(action, strings, options.country),
  }));
};

export type ReleaseType = "single" | "ep" | "album";
export interface FollowRelease {
  readonly key: string;
  readonly artistKey: string;
  readonly title: string;
  readonly type: ReleaseType;
  readonly releaseDate: string;
  readonly artworkUrl: string | null;
  readonly explicit: boolean;
  readonly browseId: string | null;
  readonly videoIds: readonly string[];
  /** The matched album's songs in album order (`releaseSongs`); absent on a match kept before them. */
  readonly songs?: readonly ReleaseSong[];
  readonly recordingKeys: readonly string[];
  readonly libraryAlbumId?: number | null;
}
/** A song of a release's YT Music album, as New releases for you shows and streams it. */
export interface ReleaseSong {
  readonly videoId: string;
  readonly title: string;
  readonly artists: readonly string[];
  readonly durationMs: number | null;
  readonly artworkUrl: string | null;
}
/** A YT Music album page as a release check reads it: only the video ids are sure to be there. */
export interface ReleaseAlbumRead {
  readonly artists?: readonly string[];
  readonly artworkUrl?: string | null;
  readonly tracks: readonly {
    readonly videoId: string;
    readonly title?: string;
    /** Its own credit; empty or absent takes the album's. */
    readonly artists?: readonly string[];
    readonly durationMs?: number | null;
  }[];
}
/**
 * [album]'s songs for [release], in album order: each with its own credit or the album's, and
 * the album's cover or Deezer's. Undefined when the read lacks a song's title.
 */
export const releaseSongs = (
  album: ReleaseAlbumRead,
  release: FollowRelease,
): ReleaseSong[] | undefined => {
  if (album.tracks.length === 0) return undefined;
  const songs: ReleaseSong[] = [];
  for (const track of album.tracks) {
    if (track.title === undefined) return undefined;
    songs.push({
      videoId: track.videoId,
      title: track.title,
      artists: track.artists?.length ? [...track.artists] : [...(album.artists ?? [])],
      durationMs: track.durationMs ?? null,
      artworkUrl: album.artworkUrl ?? release.artworkUrl,
    });
  }
  return songs;
};
/** [release] matched to [browseId] with the album's songs as [album] read them. */
export const matchedRelease = (
  release: FollowRelease,
  browseId: string,
  album: ReleaseAlbumRead,
): FollowRelease => {
  const { songs: _earlier, ...rest } = release;
  const songs = releaseSongs(album, release);
  return {
    ...rest,
    browseId,
    videoIds: album.tracks.map((t) => t.videoId),
    ...(songs === undefined ? {} : { songs }),
  };
};
const DAY = 86_400_000;
/** What decides whether a release is in the feed at all, matched or not. */
interface FeedInput {
  readonly follows: readonly FollowedArtist[];
  readonly releases: readonly FollowRelease[];
  readonly hidden: readonly string[];
  readonly countedPlays: readonly string[];
  readonly now: number;
  readonly blockExplicit?: boolean;
}
/**
 * The releases inside a follow's window (from 30 days before the follow's day to [now]), neither
 * hidden, played nor blocked as explicit, in the feed's order: newest first.
 */
const feedReleases = (input: FeedInput): FollowRelease[] => {
  const follows = new Map(input.follows.map((f) => [f.key, f]));
  const hidden = new Set(input.hidden);
  const played = new Set(input.countedPlays);
  return input.releases
    .filter((r) => {
      const follow = follows.get(r.artistKey);
      const date = Date.parse(r.releaseDate);
      return (
        follow !== undefined &&
        Number.isFinite(date) &&
        date <= input.now &&
        date >= Math.floor(follow.followedAt / DAY) * DAY - 30 * DAY &&
        !hidden.has(r.key) &&
        !(input.blockExplicit && r.explicit) &&
        ![...r.videoIds, ...r.recordingKeys].some((id) => played.has(id))
      );
    })
    .sort((a, b) => compareStrings(b.releaseDate, a.releaseDate) || compareNames(a.key, b.key));
};
/** Whether the owner can play [release]: it's in the Library, or matched on YT Music while it's on. */
const playable = (release: FollowRelease, ytMusic: boolean): boolean =>
  Boolean(release.libraryAlbumId) || (ytMusic && release.browseId !== null);
/** [releases] with one release per key: a collaboration followed through two artists is one. */
const oncePerKey = (releases: readonly FollowRelease[]): FollowRelease[] => {
  const seen = new Set<string>();
  return releases.filter((r) => {
    if (seen.has(r.key)) return false;
    seen.add(r.key);
    return true;
  });
};
/**
 * Played and hidden releases never return.
 * Only a release the owner can play is a card (`ytMusic`, on unless false, is YT Music's switch);
 * `followReleasesToSearch` names the others a check looks for.
 */
export const followFeed = (
  input: FeedInput & {
    readonly enabled?: boolean;
    readonly ytMusic?: boolean;
    readonly shows?: readonly FollowShow[];
    readonly country?: string;
    /** The Brazilian states shows are wanted from (`showInStates`); absent or empty, all. */
    readonly states?: readonly BrazilState[];
  },
) => {
  const follows = new Map(input.follows.map((f) => [f.key, f]));
  const cards = new Map<string, FollowShow>();
  const performers = new Map<string, Set<string>>();
  const eligibleShows =
    input.enabled === false
      ? []
      : [...(input.shows ?? [])]
          .filter((s) => {
            const eligible =
              !s.suppressed &&
              follows.get(s.artistKey)?.level === "shows" &&
              s.country === input.country &&
              Date.parse(s.startsAt) > input.now &&
              showInStates(s, input.states ?? []);
            return eligible;
          })
          .sort(
            (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt) || compareNames(a.id, b.id),
          );
  const byArtist = new Map<string, FollowShow[]>();
  for (const show of eligibleShows) {
    const shows = byArtist.get(show.artistKey) ?? [];
    if (!shows.some((s) => s.id === show.id)) shows.push(show);
    byArtist.set(show.artistKey, shows);
  }
  const artistShows = Object.fromEntries(byArtist);
  for (const show of eligibleShows) {
    const card = cards.get(show.id);
    if (!card) cards.set(show.id, show);
    if (show.country !== "BR") continue;
    if (card && !card.festivalName && show.festivalName)
      cards.set(show.id, { ...card, festivalName: show.festivalName });
    const names = performers.get(show.id) ?? new Set<string>();
    names.add(follows.get(show.artistKey)!.name);
    performers.set(show.id, names);
  }
  const showCards = [...cards.values()].map((show) => {
    const names = performers.get(show.id);
    return names && names.size > 1 ? { ...show, artistNames: [...names].join(", ") } : show;
  });
  const ytMusic = input.ytMusic !== false;
  return {
    showCards,
    artistShows,
    releaseCards:
      input.enabled === false
        ? []
        : oncePerKey(feedReleases(input).filter((r) => playable(r, ytMusic))),
  };
};
/**
 * The releases a Follows check looks for on YT Music, in the order it asks: each in the feed
 * (`followFeed`'s rule, whatever the switches) with no YT Music match and no Library album,
 * newest first. One already playable through another followed artist isn't asked for.
 */
export const followReleasesToSearch = (input: FeedInput): FollowRelease[] => {
  const feed = feedReleases(input);
  const playableKeys = new Set(feed.filter((r) => playable(r, true)).map((r) => r.key));
  return oncePerKey(feed.filter((r) => !playableKeys.has(r.key)));
};
/**
 * How far back a release lookup for any artist (`artistReleasesToSearch`) looks: New releases for
 * you's 30 local days, with a day to spare for any time zone.
 */
export const ARTIST_RELEASE_DAYS = 31;
/** Whether [release] came out within `ARTIST_RELEASE_DAYS` of [now], or is still to come. */
const recentOrComing = (release: FollowRelease, now: number): boolean => {
  const date = Date.parse(release.releaseDate);
  return Number.isFinite(date) && date >= Math.floor(now / DAY) * DAY - ARTIST_RELEASE_DAYS * DAY;
};
/**
 * The releases a release lookup for any artist gives: out within `ARTIST_RELEASE_DAYS` (from
 * that many UTC days before [now]'s day to [now]) and not hidden, newest first. Played and
 * explicit ones stay: New releases for you keeps a song already played and skips an explicit one
 * only when it plays.
 */
export const recentArtistReleases = (input: {
  readonly releases: readonly FollowRelease[];
  readonly hidden: readonly string[];
  readonly now: number;
}): FollowRelease[] => {
  const hidden = new Set(input.hidden);
  return input.releases
    .filter(
      (r) =>
        recentOrComing(r, input.now) &&
        Date.parse(r.releaseDate) <= input.now &&
        !hidden.has(r.key),
    )
    .sort((a, b) => compareStrings(b.releaseDate, a.releaseDate) || compareNames(a.key, b.key));
};
/**
 * The releases a release lookup for any artist looks for on YT Music, in the order it asks: the
 * recent ones (`recentArtistReleases`) with no YT Music match and no Library album, once per key.
 */
export const artistReleasesToSearch = (input: {
  readonly releases: readonly FollowRelease[];
  readonly hidden: readonly string[];
  readonly now: number;
}): FollowRelease[] => {
  const recent = recentArtistReleases(input);
  const playableKeys = new Set(recent.filter((r) => playable(r, true)).map((r) => r.key));
  return oncePerKey(recent.filter((r) => !playableKeys.has(r.key)));
};
/**
 * What a release lookup keeps for an artist not followed: [fresh] with [previous]'s matches
 * (`keepFollowReleases`), only the recent and coming ones. A follow's check reads the rest.
 */
export const artistReleasesKept = (
  fresh: readonly FollowRelease[],
  previous: readonly FollowRelease[] | undefined,
  now: number,
): FollowRelease[] => keepFollowReleases(fresh, previous).filter((r) => recentOrComing(r, now));
/** An artist not followed has their releases looked up again after 24 hours. */
export const artistReleasesDue = (last: number | null, now: number): boolean =>
  checkDue(last, now, "background");
/** The Albums search that looks for [release] by [artist] on YT Music. */
export const followReleaseQuery = (release: FollowRelease, artist: string): string =>
  `${artist} ${release.title}`;

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;
/** Null means a failed response, distinct from a successful empty list. */
export const deezerReleases = (value: unknown, artistKey: string): FollowRelease[] | null => {
  if (!record(value) || !Array.isArray(value.data)) return null;
  return value.data.flatMap((r: unknown) => {
    if (
      !record(r) ||
      typeof r.id !== "number" ||
      typeof r.title !== "string" ||
      !["single", "ep", "album"].includes(String(r.record_type)) ||
      typeof r.release_date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(r.release_date) ||
      !Number.isFinite(Date.parse(r.release_date))
    )
      return [];
    return [
      {
        key: `deezer:${r.id}`,
        artistKey,
        title: r.title,
        type: r.record_type as ReleaseType,
        releaseDate: r.release_date,
        artworkUrl: typeof r.cover_medium === "string" ? r.cover_medium : null,
        explicit: r.explicit_lyrics === true,
        browseId: null,
        videoIds: [],
        recordingKeys: [],
      },
    ];
  });
};
/** The first page of a Deezer artist's releases, at most [limit] (100 unless given). */
export const deezerArtistAlbumsUrl = (deezerId: number, limit = 100): string =>
  `https://api.deezer.com/artist/${deezerId}/albums?limit=${limit}`;
/**
 * The next page of [deezerId]'s releases a Deezer albums reply names, over
 * HTTPS; null on the last page or when it points anywhere but that artist's albums.
 */
export const deezerReleasesNext = (value: unknown, deezerId: number): string | null => {
  if (!record(value) || typeof value.next !== "string") return null;
  const next = value.next.replace(/^http:/, "https:");
  const albums = `https://api.deezer.com/artist/${deezerId}/albums`;
  return next.startsWith(albums) && /^(?:\?.*)?$/.test(next.slice(albums.length)) ? next : null;
};
/**
 * A check's [fresh] releases with what [previous] knew: YT Music matches made
 * earlier stay, and releases Deezer no longer lists stay at the end.
 */
export const keepFollowReleases = (
  fresh: readonly FollowRelease[],
  previous: readonly FollowRelease[] | undefined,
): FollowRelease[] => {
  const known = new Map(previous?.map((r) => [r.key, r]));
  const kept = fresh.map((r) => {
    const earlier = known.get(r.key);
    return earlier?.browseId
      ? {
          ...r,
          browseId: earlier.browseId,
          videoIds: earlier.videoIds,
          ...(earlier.songs === undefined ? {} : { songs: earlier.songs }),
        }
      : r;
  });
  const seen = new Set(kept.map((r) => r.key));
  return [...kept, ...(previous?.filter((r) => !seen.has(r.key)) ?? [])];
};
export const resolveDeezerFollowArtist = (value: unknown, name: string): number | null => {
  const candidates = deezerFollowArtists(value)
    ?.filter((a) => followArtistKey(a.name) === followArtistKey(name))
    .sort((a, b) => b.fans - a.fans);
  return candidates?.[0]?.deezerId ?? null;
};
export const matchFollowRelease = <
  A extends {
    readonly title: string;
    readonly releaseType?: ReleaseType | null;
  },
>(
  release: FollowRelease,
  albums: readonly A[],
): A | null =>
  albums.find(
    (a) =>
      releaseTitle(a.title) === releaseTitle(release.title) &&
      (a.releaseType ?? "album") === release.type,
  ) ?? null;
/** What tapping a new release the Library lacks does (`followReleaseOpening`). */
export type FollowReleaseOpening =
  | { readonly kind: "open"; readonly browseId: string }
  | { readonly kind: "search" }
  | { readonly kind: "ytMusicOff" }
  | { readonly kind: "noAnswer" }
  | { readonly kind: "notFound" }
  /** A matched release's album is gone from YT Music (`followAlbumOpening`). */
  | { readonly kind: "gone" };
/**
 * Opening a new release the Library lacks: with YT Music off it says so, even
 * for a matched release; a matched one opens; an unmatched one asks for an
 * Albums search first. With the search's albums ([found], null when it failed
 * or was offline) the release by the same artist opens, a failure is no
 * answer, and only a search that answered without it is "Not on YouTube Music yet".
 */
export const followReleaseOpening = (
  release: FollowRelease,
  state: {
    readonly ytMusic: boolean;
    readonly found?:
      | readonly {
          readonly title: string;
          readonly releaseType?: ReleaseType | null;
          readonly browseId: string;
          readonly artists: readonly string[];
        }[]
      | null;
  },
): FollowReleaseOpening => {
  if (!state.ytMusic) return { kind: "ytMusicOff" };
  if (state.found === undefined)
    return release.browseId ? { kind: "open", browseId: release.browseId } : { kind: "search" };
  if (state.found === null) return { kind: "noAnswer" };
  const match = matchFollowRelease(
    release,
    state.found.filter((a) =>
      a.artists.some((name) => followArtistKey(name) === release.artistKey),
    ),
  );
  return match === null ? { kind: "notFound" } : { kind: "open", browseId: match.browseId };
};
/**
 * What reading a matched release's album page said: its songs; `missing` when YT Music answered
 * without the album; `noAnswer` for anything else (offline, switched off, a passing error).
 */
export type FollowAlbumRead =
  | {
      readonly videoIds: readonly string[];
      /** The page's songs, when the read has them, kept with the match (`ReleaseAlbumRead`). */
      readonly album?: ReleaseAlbumRead;
    }
  | "missing"
  | "noAnswer";
/**
 * Opening a matched release on its album [browseId], by what reading the page said ([read]): only
 * an album YT Music answers without, or with no songs, is gone, and the release then loses its
 * match (`unmatchFollowRelease`). No answer still opens the page, which says why itself, and the
 * match stays.
 */
export const followAlbumOpening = (
  browseId: string,
  read: FollowAlbumRead,
): Extract<FollowReleaseOpening, { kind: "open" | "gone" }> =>
  read === "missing" || (typeof read === "object" && read.videoIds.length === 0)
    ? { kind: "gone" }
    : { kind: "open", browseId };
/**
 * [releases] with [key]'s YT Music match and songs dropped: it hides until a later check's
 * search finds it again (`followReleasesToSearch`).
 */
export const unmatchFollowRelease = (
  releases: readonly FollowRelease[],
  key: string,
): FollowRelease[] =>
  releases.map((r) => {
    if (r.key !== key) return r;
    const { songs: _gone, ...rest } = r;
    return { ...rest, browseId: null, videoIds: [] };
  });
/** Home opening checks after 12 hours, the daily background task after 24. */
export type FollowCheckContext = "home" | "background";
export const checkDue = (last: number | null, now: number, context: FollowCheckContext): boolean =>
  last === null || now - last >= (context === "home" ? 12 : 24) * 3_600_000;
/**
 * Whether a visit to Home asks the shared show calendar, last answered in full at [answeredAt]: a
 * day later, as the daily check does. A clock set back doesn't hold it off until it catches up.
 */
export const showCalendarDue = (answeredAt: number | null, now: number): boolean =>
  answeredAt === null || now < answeredAt || checkDue(answeredAt, now, "background");
/** What a calendar answer was for, kept as a hash so the phone stores no email or artist with it. */
export const showCalendarKey = (input: {
  readonly account: string | null;
  readonly country: string;
  readonly follows: readonly FollowedArtist[];
}): string =>
  hash(
    JSON.stringify([
      input.account,
      input.country,
      input.follows
        .filter((follow) => follow.level === "shows")
        .map((follow) => `${follow.key} ${follow.followedAt}`)
        .sort(),
    ]),
  ).toString(16);
// Checks often stop at the first artist. Index longer lists only as the check progresses.
const firstCheck = <T extends { readonly key: string }>(rows: readonly T[]) => {
  let next = 0;
  let requests = 0;
  let seen: Map<string, T> | undefined;
  return (key: string): T | undefined => {
    if (rows.length < 64 || requests++ < 4) return rows.find((row) => row.key === key);
    seen ??= new Map();
    const hit = seen.get(key);
    if (hit !== undefined) return hit;
    while (next < rows.length) {
      const row = rows[next++]!;
      if (!seen.has(row.key)) seen.set(row.key, row);
      if (row.key === key) return row;
    }
    return undefined;
  };
};

/**
 * Whether a Follows check has anything to ask for: the switch is on and some follow's releases,
 * or a shows-level follow's shows in `country` ("" when shows can't be checked), are due.
 */
export const followCheckDue = (input: {
  readonly enabled: boolean;
  readonly follows: readonly FollowedArtist[];
  readonly releaseChecks: readonly { readonly key: string; readonly checkedAt: number }[];
  readonly showChecks: readonly {
    readonly key: string;
    readonly country: string;
    readonly checkedAt: number;
  }[];
  readonly country: string;
  readonly now: number;
  readonly context: FollowCheckContext;
}): boolean => {
  if (!input.enabled) return false;
  const release = firstCheck(input.releaseChecks);
  const show = firstCheck(input.showChecks);
  return input.follows.some((follow) => {
    const releases = release(follow.key);
    if (checkDue(releases?.checkedAt ?? null, input.now, input.context)) return true;
    if (follow.level !== "shows" || input.country === "") return false;
    const shows = show(follow.key);
    return shows?.country !== input.country || checkDue(shows.checkedAt, input.now, input.context);
  });
};
/**
 * The artists a show check may ask about in a UTC day: Wave's sync service
 * allows each account 200 Ticketmaster attraction searches and 200 event
 * lookups a day, and an artist costs at most one of each.
 */
export const TICKETMASTER_ARTISTS_PER_DAY = 200;
/** Where a device keeps the artists it asked about today (`showChecksLeftToday`'s [asked]); never synced. */
export const SHOW_CHECKS_TODAY_SETTING = "shows.checksToday";
/** The UTC day [now] falls in, as the sync service counts its daily limits. */
export const showCheckDay = (now: number): number => Math.floor(now / (24 * 3_600_000));
/**
 * How many more artists a show check may ask about today, given the phone's
 * count of those it asked ([asked], null before any).
 */
export const showChecksLeftToday = (
  asked: { readonly day: number; readonly count: number } | null,
  now: number,
): number =>
  asked === null || asked.day !== showCheckDay(now)
    ? TICKETMASTER_ARTISTS_PER_DAY
    : Math.max(0, TICKETMASTER_ARTISTS_PER_DAY - asked.count);
/**
 * The shows-level follows whose shows in [country] are due, in the order a
 * show check asks them: never checked there first (in follow order), then the
 * oldest check first, so a check cut short by the daily limit leaves the most
 * recently checked artists for the next day.
 */
export const dueShowChecks = <F extends FollowedArtist>(input: {
  readonly follows: readonly F[];
  readonly showChecks: readonly {
    readonly key: string;
    readonly country: string;
    readonly checkedAt: number;
  }[];
  readonly country: string;
  readonly now: number;
  readonly context: FollowCheckContext;
}): F[] => {
  const show = firstCheck(input.showChecks);
  return input.follows
    .filter((follow) => follow.level === "shows")
    .map((follow) => {
      const check = show(follow.key);
      return { follow, checkedAt: check?.country === input.country ? check.checkedAt : 0 };
    })
    .filter(({ checkedAt }) => checkedAt === 0 || checkDue(checkedAt, input.now, input.context))
    .sort((a, b) => a.checkedAt - b.checkedAt)
    .map(({ follow }) => follow);
};
export const releaseDateLine = (date: string, now: number, strings: Catalogue = en): string => {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const today = new Date(now);
  const days = Math.floor(
    (Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) -
      Date.UTC(year, month - 1, day)) /
      DAY,
  );
  if (days === 0) return strings.newReleases.today;
  if (days === 1) return strings.newReleases.yesterday;
  if (days > 1 && days < 7) return strings.newReleases.daysAgo(days);
  return strings.newReleases.absoluteDate(month, day, year !== today.getFullYear() ? year : null);
};

/**
 * A New releases tile's furniture line: the release's kind before its date ("EP · 3 days ago"),
 * so nothing sits over the cover.
 */
export const releaseCaptionLine = (
  release: { readonly type: ReleaseType; readonly releaseDate: string },
  now: number,
  strings: Catalogue = en,
): string =>
  `${strings.newReleases[release.type]} · ${releaseDateLine(release.releaseDate, now, strings)}`;

export interface FollowShow {
  /** Only on a shared Home ticket, derived from this listener's follows. */
  readonly artistNames?: string;
  /** The official festival name, even when only one performer is followed. */
  readonly festivalName?: string;
  readonly soldOut?: boolean;
  readonly announcement?: boolean;
  /** Kept on device across calendar outages, never drawn. */
  readonly suppressed?: boolean;
  /** Venue wall time when a source also supplies the absolute start. */
  readonly venueStart?: string;
  readonly id: string;
  readonly artistKey: string;
  readonly country: string;
  readonly startsAt: string;
  readonly city: string;
  readonly venue: string;
  readonly ticketUrl: string;
}
const embedded = (value: unknown, key: string): unknown[] | null => {
  if (!record(value)) return null;
  if (record(value._embedded) && Array.isArray(value._embedded[key]))
    return value._embedded[key] as unknown[];
  return record(value.page) && value.page.totalElements === 0 ? [] : null;
};
export const ticketmasterAttraction = (value: unknown, name: string): string | null => {
  const match = embedded(value, "attractions")?.find(
    (a) =>
      record(a) &&
      typeof a.id === "string" &&
      typeof a.name === "string" &&
      followArtistKey(a.name) === followArtistKey(name) &&
      Array.isArray(a.classifications) &&
      a.classifications.some(
        (c: unknown) => record(c) && record(c.segment) && c.segment.name === "Music",
      ),
  );
  return record(match) ? (match.id as string) : null;
};
export const ticketmasterShows = (value: unknown, artistKey: string): FollowShow[] | null => {
  const events = embedded(value, "events");
  if (events === null) return null;
  return events.flatMap((e) => {
    if (
      !record(e) ||
      typeof e.id !== "string" ||
      typeof e.url !== "string" ||
      !e.url.startsWith("https://") ||
      !record(e.dates) ||
      !record(e.dates.start) ||
      (record(e.dates.status) &&
        ["cancelled", "postponed"].includes(String(e.dates.status.code))) ||
      e.dates.start.dateTBD === true ||
      e.dates.start.dateTBA === true ||
      !record(e._embedded) ||
      !Array.isArray(e._embedded.venues)
    )
      return [];
    const v: unknown = e._embedded.venues[0];
    if (
      !record(v) ||
      typeof v.name !== "string" ||
      !record(v.city) ||
      typeof v.city.name !== "string" ||
      !record(v.country) ||
      typeof v.country.countryCode !== "string"
    )
      return [];
    const start = e.dates.start;
    const venueStart =
      typeof start.localDate === "string" &&
      /^\d{4}-\d\d-\d\d$/.test(start.localDate) &&
      typeof start.localTime === "string" &&
      /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(start.localTime)
        ? start.localDate + "T" + start.localTime
        : undefined;
    // Date-only shows remain visible through the local show date.
    const startsAt =
      typeof start.dateTime === "string"
        ? start.dateTime
        : typeof start.localDate === "string"
          ? (venueStart ?? start.localDate + "T23:59:59")
          : "";
    if (!Number.isFinite(Date.parse(startsAt))) return [];
    return [
      {
        id: e.id,
        artistKey,
        country: v.country.countryCode.toUpperCase(),
        startsAt,
        ...(venueStart ? { venueStart } : {}),
        city: v.city.name,
        venue: v.name,
        ticketUrl: e.url,
      },
    ];
  });
};
