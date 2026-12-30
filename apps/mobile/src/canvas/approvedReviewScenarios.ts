/** Deterministic, page-local data for reviewing the approved mobile screens (#3060). */
import type { UntargetedScenario } from "./scenarios";
import { replaceWithSongPlays } from "./madeUpSongPlays";
import { madeUpSongPath } from "./madeUpSongs";
import { waitForControl } from "./waitFor";
import type { OrbitCoverFound, OrbitSong, ServedOrbit } from "@wave/core";

const artists = ["The Harbor Lights", "Violet Lamp", "Ana Moura Lins", "Night Ferry"];
const duplicateTitle = "Paper Moonrise";
const longAlbumTitle = "A Quiet Harbor Between the Mountains and the Pale Morning Sky";
const songs = Array.from({ length: 24 }, (_, place) => {
  const artist = artists[place % artists.length]!;
  return {
    title:
      place < 2
        ? duplicateTitle
        : `${["Paper", "Glass", "Quiet", "Golden"][place % 4]} ${["Moonrise", "Harbor", "Garden", "Sunset", "Dawn", "Mist"][Math.floor(place / 4)]}`,
    artist: place < 2 ? artists[0]! : artist,
    album: place < 2 ? "Paper Skies" : `${artist} ${1 + Math.floor(place / 8)}`,
    genre: ["Indie rock", "Pop", "MPB", "Electronic"][place % 4],
    year: 2024 - (place % 4),
    trackNumber: place + 1,
    durationMs: 180_000,
  } as const;
});

const reviewFolder = "approved-review";
const playedFolder = "approved-review-plays";

/** Keep title order for the previews, even when the page also has a Library snapshot. */
const reviewSongs = async (folder: string) => {
  const { canvasDatabase } = await import("./canvasDatabase");
  const { tracks } = await import("@wave/client/db/schema");
  const { inArray } = await import("drizzle-orm");
  const paths = songs.map((_, place) => madeUpSongPath(folder, place));
  return canvasDatabase()
    .db.select({ id: tracks.id, title: tracks.title })
    .from(tracks)
    .where(inArray(tracks.path, paths))
    .orderBy(tracks.titleSort, tracks.path)
    .all();
};

const withSongPlays = () =>
  replaceWithSongPlays(
    playedFolder,
    songs,
    songs.map((_, song) => ({
      song,
      startedAt: Date.now() - (songs.length - song) * 86_400_000,
    })),
  );

/** Seed synthetic rows into this Canvas page's in-memory database. */
const readyLibrary = async (variant?: "played" | "long-title") => {
  const { saveMadeUpSongs, madeUpSongsChanged } = await import("./madeUpSongs");
  const { setCanvasOnline } = await import("./canvasConnectivity");
  const { readLibrary } = await import("./libraryRead");

  const { setYtMusicEnabled } = await import("@/settings/ytMusic");
  const { setLyricsAndGenreLookupsEnabled } = await import("@/settings/lyricsAndGenre");
  setCanvasOnline(false);
  setLyricsAndGenreLookupsEnabled(false);
  setYtMusicEnabled(true);
  if (variant === "played") await withSongPlays();
  else
    await saveMadeUpSongs(
      reviewFolder,
      variant === "long-title"
        ? songs.map((song) =>
            song.album === "Ana Moura Lins 1" ? { ...song, album: longAlbumTitle } : song,
          )
        : songs,
    );
  await (await import("./madeUpLibrary")).madeUpSongsLookedUp();
  const librarySongs = await reviewSongs(variant === "played" ? playedFolder : reviewFolder);
  // Four different covers for Forgotten favorites and the personal playlist mosaic.
  const picks = librarySongs.filter((song) => song.title.endsWith("Harbor"));
  await readLibrary((store) =>
    store.setFavorites(
      picks.map(({ id }) => id),
      true,
    ),
  );
  await readLibrary((store) =>
    store.createPlaylist(
      "Noites de papel",
      [...picks, ...librarySongs.filter((song) => !picks.includes(song)).slice(0, 4)].map(
        ({ id }) => ({ source: "library", trackId: id }),
      ),
    ),
  );

  await madeUpSongsChanged();
  return librarySongs;
};

/** Follows three of [names] and gives each a show to come. */
const saveShows = async (names: readonly string[]) => {
  const { followArtistKey } = await import("@wave/core");
  const { readLibrary } = await import("./libraryRead");
  const { followCountry } = await import("@/settings/followCountry");
  followCountry.set("BR");
  const venues = [
    ["São Paulo", "Casa do Porto"],
    ["Curitiba", "Teatro da Serra"],
    ["Recife", "Galpão do Cais"],
  ] as const;
  for (const [place, [city, venue]] of venues.entries()) {
    const name = names[place]!;
    const artistKey = followArtistKey(name);
    const day = new Date(Date.now() + (place + 2) * 7 * 86_400_000).toISOString().slice(0, 10);
    await readLibrary((store) => store.setFollow({ name }, "shows"));
    // Already checked, so the release check asks nothing about a made-up artist.
    await readLibrary((store) => store.saveFollowReleases(artistKey, [], Date.now()));
    await readLibrary((store) =>
      store.saveFollowShows({
        key: artistKey,
        attractionId: `canvas-${place}`,
        country: "BR",
        checkedAt: Date.now(),
        shows: [
          {
            id: `canvas-show-${place}`,
            artistKey,
            country: "BR",
            startsAt: `${day}T21:00:00`,
            city,
            venue,
            ticketUrl: "https://tickets.example/",
          },
        ],
      }),
    );
  }
};

const reviewArtist = async () => {
  await readyLibrary();
  const { readLibrary } = await import("./libraryRead");
  const {
    artists: [artist],
  } = await readLibrary((store) => store.namedRows(artists));
  if (!artist) throw new Error("Approved review fixture did not create an artist");
  return artist;
};

const reviewAlbum = async (variant?: "long-title") => {
  await readyLibrary(variant);
  const { readLibrary } = await import("./libraryRead");
  const { albums } = await readLibrary((store) => store.namedRows(artists));
  const album = variant ? albums.find((row) => row.title === longAlbumTitle) : albums[0];
  if (!album) throw new Error("Approved review fixture did not create an album");
  (await import("@/library/routes")).openAlbum(album.id, album);
};

const showDownloads = async (state: "queue" | "single-failure") => {
  await (await import("./screenScenarios")).releaseNoticeSaid();
  (await import("@/settings/ytMusic")).setYtMusicEnabled(true);
  const { madeUpDownloads } = await import("./undoScenarios");
  const { journal } = await import("@/ytmusic/downloadJournal");
  if (state === "queue") {
    // The app may still be starting. Subscribe before the fixture's only journal update.
    (await import("@/ytmusic/downloadRun")).followDownloadRuns();
    journal.set(madeUpDownloads(5, 3));
    await waitForControl(() => document.querySelector('[role="progressbar"]'), "Download run");
    return;
  }
  const { ytAudioRejection } = await import("@wave/core");
  const job = madeUpDownloads(1, 1)[0]!;
  journal.set([{ ...job, reason: "ytUnavailable", cause: ytAudioRejection(job.song, 242_000)! }]);
};

const seedOtherOrbits = async () => {
  const { signInCanvasAccount } = await import("./canvasAccount");
  const { keepOrbitCovers, keepOtherOrbits, setOtherOrbitsChoice } =
    await import("@/home/otherOrbitsStore");
  const { showListening } = await import("./otherOrbitsFixture");
  const { madeUpPicture } = await import("./madeUpPicture");
  signInCanvasAccount({ email: "canvas-owner@example.com", name: "Alex", photoUrl: null });
  const names = ["Marina", "Caio", "Teo", "Bia", "Lu", "Rafa"];
  const now = Date.now();
  const covers = new Map<string, OrbitCoverFound>();
  const orbits: ServedOrbit[] = names.map((name, person) => ({
    accountId: `canvas-${name.toLowerCase()}`,
    name,
    photo: null,
    summary: {
      at: now - (person + 1) * 86_400_000,
      orbit: Array.from({ length: 9 }, (_, place): OrbitSong => {
        const recordingKey = `canvas-orbit-${person}-${place}`;
        const picture = madeUpPicture(person * 9 + place);
        covers.set(recordingKey, { library: picture, lookedUp: picture });
        return {
          recordingKey,
          videoId: null,
          title: [duplicateTitle, "Soft Morning", "Glass Harbor"][place % 3]!,
          credit: artists[(person + place) % artists.length]!,
          album: `${name} ${place + 1}`,
          albumArtist: artists[person % artists.length]!,
          durationMs: 180_000,
        };
      }),
      taste: { songs: [], artists: [], genres: [] },
      disliked: [],
    },
  }));
  keepOrbitCovers(covers);
  keepOtherOrbits({ readAt: now, orbits });
  setOtherOrbitsChoice(["canvas-marina", "canvas-caio", "canvas-teo", "canvas-bia"]);
  // The first focus read can finish after sign-in. Replay the service answer once Home is mounted.
  const listen = () => showListening(orbits, true);
  listen();
  return listen;
};

const homeMostPlayed = (
  name: string,
  selected: "songs" | "albums" | "artists" | "favorites",
): UntargetedScenario => ({
  name,
  route: "/",
  target: null,
  shows: `Home's Most played section with its ${selected} tab selected and synthetic rows.`,
  open: async () => {
    await withSongPlays();
    await (await import("./madeUpLibrary")).madeUpSongsLookedUp();
    const rows = await reviewSongs(playedFolder);
    await (
      await import("@/library/favorites")
    ).setFavorites(
      rows.slice(0, 4).map(({ id }) => id),
      true,
    );
    await (await import("./madeUpSongs")).madeUpSongsChanged();
    const { currentHomeArrangement, setHomeArrangement } =
      await import("@/home/homeArrangementSetting");
    const arrangement = currentHomeArrangement();
    setHomeArrangement({
      ...arrangement,
      sections: ["most-played", ...arrangement.sections.filter((id) => id !== "most-played")],
    });
    const { strings } = (await import("@/localisation/localisation")).currentLocalisation();
    const label =
      selected === "favorites" ? strings.home.sections.favorites : strings.stats.facts[selected];
    const mostPlayed = () => {
      const group = document.querySelector(
        `[role="tablist"][aria-label="${strings.home.sections["most-played"]}"]`,
      );
      const tabs = group?.querySelectorAll<HTMLElement>('[role="tab"]');
      if (tabs?.length !== 4) return null;
      const tab = [...tabs].find((element) => element.getAttribute("aria-label") === label);
      // The switch sits in a measured motion slot. Its next sibling outside
      // the single-child wrappers is the ranking, regardless of slot depth.
      let wrapper = group?.parentElement;
      while (wrapper && !wrapper.nextElementSibling) wrapper = wrapper.parentElement;
      return tab && { tab, preview: wrapper?.nextElementSibling };
    };
    (await waitForControl(mostPlayed, name)).tab.click();
    const expected = {
      songs: strings.stats.compactPlays(2),
      albums: "Night Ferry 3",
      artists: strings.stats.plays(7),
      favorites: "Glass Garden",
    };
    await waitForControl(() => {
      const current = mostPlayed();
      if (current?.tab.getAttribute("aria-selected") !== "true") return null;
      // Verify both the selected tab and its expected preview content.
      return current.preview?.textContent?.includes(expected[selected]) ? true : null;
    }, `${name} preview`);
  },
});

export const APPROVED_REVIEW_SCENARIOS: readonly UntargetedScenario[] = [
  homeMostPlayed("home-most-played-songs", "songs"),
  homeMostPlayed("home-most-played-albums", "albums"),
  homeMostPlayed("home-most-played-artists", "artists"),
  homeMostPlayed("home-most-played-favorites", "favorites"),
  {
    name: "approved-dj-jam",
    route: "/dj",
    target: null,
    shows: "DJ in Jam with synthetic public profiles and two people selected.",
    open: async () => {
      await seedOtherOrbits();
      const { setYtMusicEnabled } = await import("@/settings/ytMusic");
      const { djJamRemembered } = await import("@/dj/djJam");
      setYtMusicEnabled(true);
      djJamRemembered.set({ mode: "jam", picked: ["owner", "canvas-marina", "canvas-caio"] });
    },
  },
  {
    name: "approved-all-orbits-picker",
    route: "/",
    target: null,
    shows: "All Orbits picker with synthetic people, selection and current listening state.",
    open: async () => {
      const listen = await seedOtherOrbits();
      const { currentHomeArrangement, setHomeArrangement } =
        await import("@/home/homeArrangementSetting");
      const arrangement = currentHomeArrangement();
      setHomeArrangement({
        ...arrangement,
        sections: ["in-your-orbit", ...arrangement.sections.filter((id) => id !== "in-your-orbit")],
      });
      const { strings } = (await import("@/localisation/localisation")).currentLocalisation();
      const text = strings.home.otherOrbits;
      const action = await waitForControl(
        () =>
          [...document.querySelectorAll<HTMLElement>('[role="button"]')].find(
            (element) =>
              (element.getAttribute("aria-label") ?? element.textContent?.trim()) === text.all(4),
          ),
        "All Orbits picker action",
      );
      listen();
      action.click();
      await waitForControl(
        () => document.querySelector(`input[aria-label="${text.search}"]`),
        "All Orbits picker",
      );
      listen();
      await waitForControl(
        () =>
          document.querySelectorAll(`[aria-label="${text.liveName("Teo")}"]`).length >= 2
            ? true
            : null,
        "Listening now in All Orbits",
      );
    },
  },
  {
    name: "approved-discover-mix",
    route: "/",
    target: null,
    shows: "A saved Discover mix with fourteen songs.",
    open: async () => {
      await readyLibrary();
      (await import("@/ytmusic/routes")).openDiscoverMix("artist:violet-lamp");
    },
  },
  {
    name: "approved-downloads",
    route: "/settings/downloads",
    target: null,
    shows: "Downloads with three failed songs and two in progress.",
    open: () => showDownloads("queue"),
  },
  {
    name: "downloads-single-failure",
    route: "/settings/downloads",
    target: null,
    shows: "One failed download with a recorded cause and no active queue.",
    open: () => showDownloads("single-failure"),
  },
  {
    name: "approved-music-folders",
    route: "/music-folders",
    target: null,
    shows: "Music folders across two storage volumes with one excluded subfolder.",
    open: async () => {
      const { readLibrary } = await import("./libraryRead");
      const roots = await readLibrary((store) => store.listRoots);
      await readLibrary((store) =>
        store.addRoot(
          "/storage/emulated/0/Music",
          roots.map((root) => root.path),
        ),
      );
      await readLibrary((store) => store.addRoot("/storage/emulated/0/Downloads", []));
      await readLibrary((store) => store.addRoot("/storage/1A2B-3C4D/Albums", []));
      await readLibrary((store) =>
        store.addExcludedFolder("/storage/emulated/0/Music/Recordings", []),
      );
      await readyLibrary();
      (await import("@/library/libraryChanges")).publishLibraryChange({ kind: "folders" });
    },
  },
  {
    name: "approved-library-six-categories",
    route: "/library",
    target: null,
    shows:
      "The Library's six categories with synthetic songs, albums, artists, genres, favorites and playlists.",
    open: async () => {
      await readyLibrary();
      const { scanState } = await import("@/library/LibraryScan");
      await waitForControl(
        () => (scanState.get().status === "scanning" ? null : true),
        "Library scan",
      );
      const { libraryEntries } = await import("@/library/libraryEntriesSetting");
      libraryEntries.set(["songs", "playlists", "albums", "artists", "favorites", "genres"]);
    },
  },
  {
    name: "approved-library-recently-played",
    route: "/library",
    target: null,
    shows: "The default Library entries above two pages of Recently played shortcuts.",
    open: async () => {
      await readyLibrary("played");
      const { libraryShelfChoice } = await import("@/library/libraryShelf");
      libraryShelfChoice.setting.set("recently-played");
    },
  },
  {
    name: "library-upcoming-shows",
    route: "/library",
    target: null,
    shows: "Upcoming Shows as the Library's shelf, with three synthetic tickets (#3270).",
    open: async () => {
      // "played" also stops artist photo lookups before the songs are saved.
      await readyLibrary("played");
      await saveShows(artists);
      const { libraryShelfChoice } = await import("@/library/libraryShelf");
      libraryShelfChoice.setting.set("upcoming-shows");
    },
  },
  {
    name: "home-ticket-tilt",
    route: "/",
    target: null,
    shows: "Three tickets on Home with real portraits: hold one and it tilts after the finger.",
    open: async () => {
      const { artistPhotoName } = await import("@wave/core");
      const { portraitWriter } = await import("@/library/portraitCache");
      const { setYtMusicEnabled } = await import("@/settings/ytMusic");
      setYtMusicEnabled(true);
      const portraits = {
        Radiohead: "0d58cfbc90f2e776608bcdc0c45a4711",
        Björk: "592fdd6886d9885e7572e783506fcded",
        "Daft Punk": "638e69b9caaf9f9f3f8826febea7b543",
      };
      for (const [name, id] of Object.entries(portraits))
        portraitWriter(artistPhotoName(name) || name)(
          `https://cdn-images.dzcdn.net/images/artist/${id}/1000x1000-000000-80-0-0.jpg`,
        );
      await saveShows(Object.keys(portraits));
    },
  },
  {
    name: "approved-artist-discography",
    route: "/library/artists",
    target: null,
    shows: "Discography with Library albums and synthetic singles to filter by release kind.",
    open: async () => {
      const artist = await reviewArtist();
      // The artist page only joins the fixture's saved singles while Canvas reports connectivity.
      (await import("./canvasConnectivity")).setCanvasOnline(true);
      await (await import("./screenScenarios")).artistTabs(artist, "discography");
      const { library } = (await import("@/localisation/localisation")).currentLocalisation()
        .strings;
      await waitForControl(
        () => document.querySelector(`[role="button"][aria-label="${library.singlesAndEps}"]`),
        "Discography release filters",
      );
    },
  },
  {
    name: "approved-artist-detail",
    route: "/library/artists",
    target: null,
    shows: "An artist page opened from a synthetic Library artist.",
    open: async () => {
      const artist = await reviewArtist();
      (await import("@/library/routes")).openArtist(artist.id, artist);
    },
  },
  {
    name: "approved-album-long-title",
    route: "/library/albums",
    target: null,
    shows: "An album whose full title needs the centred layout below the cover.",
    open: () => reviewAlbum("long-title"),
  },
  {
    name: "approved-album-detail",
    route: "/library/albums",
    target: null,
    shows: "An album page opened from a synthetic Library album.",
    open: () => reviewAlbum(),
  },
  {
    name: "approved-search-results",
    route: "/search",
    target: null,
    shows: "Search results with synthetic Library rows.",
    open: async () => {
      await readyLibrary();
      (await import("@/search/queryRequest")).openSearch(duplicateTitle);
      const input = await waitForControl(
        () => document.querySelector<HTMLInputElement>("input"),
        "Approved Search",
      );
      input.blur();
      await waitForControl(
        () => (document.body.innerText.includes(artists[0]!) ? true : null),
        "Search results",
      );
    },
  },
  {
    name: "approved-followed-artists",
    route: "/settings/followed-artists",
    target: null,
    shows: "Followed Artists populated with synthetic artists.",
    open: async () => {
      await readyLibrary();
      const { readLibrary } = await import("./libraryRead");
      for (const name of artists.slice(0, 3))
        await readLibrary((store) =>
          store.setFollow(
            { name, ytBrowseId: `canvas-${name.toLowerCase().replaceAll(" ", "-")}` },
            "releases",
          ),
        );
      await (await import("@/library/follows")).reloadFollows();
      // At enlarged system sizes the compact title can legitimately ellipsize.
      if ((await import("./params")).getCanvasParams().fontScale > 1) return;
      const { strings } = (await import("@/localisation/localisation")).currentLocalisation();
      await document.fonts.ready;
      await waitForControl(() => {
        const title = [...document.querySelectorAll<HTMLElement>('[role="heading"]')].find(
          (node) => node.textContent === strings.settings.pages.followedArtists,
        );
        const action = [...document.querySelectorAll<HTMLElement>('[role="button"]')].find(
          (node) => node.textContent === strings.settings.preferences,
        );
        if (!title || !action || !title.clientWidth || title.scrollWidth > title.clientWidth)
          return null;
        return title.getBoundingClientRect().right <= action.getBoundingClientRect().left
          ? title
          : null;
      }, "Full Followed Artists title");
    },
  },
  {
    name: "approved-playlists",
    route: "/playlists",
    target: null,
    shows: "Personal playlists and a received invitation.",
    open: async () => {
      const rows = await readyLibrary();
      const { readLibrary } = await import("./libraryRead");
      for (const [i, name] of ["Late summer", "Quiet nights", "Sunrise"].entries())
        await readLibrary((store) =>
          store.createPlaylist(
            name,
            rows.slice(i, i + 6).map(({ id }) => ({ source: "library", trackId: id })),
          ),
        );
      (await import("@/library/playlists")).playlistsChanged(
        (await readLibrary((store) => store.listPlaylists)).map((row) => row.id),
      );
      await (await import("./collaborationScenarios")).seedReceivedInvite(-1);
    },
  },
  {
    name: "approved-smart-playlist",
    route: "/",
    target: null,
    shows:
      "An editable Forgotten favorites smart playlist with synthetic Library songs and its rules action.",
    open: async () => {
      await readyLibrary();
      (await import("./canvasDatabase"))
        .canvasDatabase()
        .exec(`UPDATE song_stars SET added_at = ${Date.now() - 365 * 86400000}`);
      await (await import("./madeUpSongs")).madeUpSongsChanged();
      const { router } = await import("expo-router");
      router.push("/library/smart/forgotten-favorites");
      await waitForControl(
        () => (location.pathname === "/library/smart/forgotten-favorites" ? true : null),
        "Editable smart playlist",
      );
    },
  },
  {
    name: "approved-library-health",
    route: "/settings/library-health",
    target: null,
    shows: "Library Health counted over the synthetic Library files.",
    open: async () => {
      await readyLibrary();
      const { showHealthOf } = await import("@/library/libraryHealth");
      const files = await (
        await import("./libraryRead")
      ).readLibrary((store) => store.listLibraryHealthSongs);
      await showHealthOf(files.map((file, i) => (i < 4 ? { ...file, thumbPath: null } : file)));
      const { withDuplicates, holdCount } = await import("./libraryHealthScenarios");
      await withDuplicates();
      await holdCount();
    },
  },
  {
    name: "approved-collaboration",
    route: "/library/playlists",
    target: null,
    shows: "The Collaboration screen with synthetic playlist members and pending invites.",
    open: async () => {
      await readyLibrary();
      const { readLibrary } = await import("./libraryRead");
      const playlist = (await readLibrary((store) => store.listPlaylists))[0];
      if (!playlist) throw new Error("Approved review fixture did not create a playlist");
      await (await import("./collaborationScenarios")).seedCollaboration(playlist);
      (await import("@/collaboration/routes")).openCollaboration(playlist.id);
    },
  },
  {
    name: "approved-duplicates",
    route: "/settings/library-health/duplicates",
    target: null,
    shows: "The duplicate copies state with synthetic matching recordings.",
    open: async () => {
      const rows = await readyLibrary();
      const { readLibrary } = await import("./libraryRead");
      const copy = rows.find((row) => row.title === duplicateTitle)!;
      await readLibrary((store) => store.setFavorites([copy.id], true));
      await readLibrary((store) =>
        store.createPlaylist("Road trip", [{ source: "library", trackId: copy.id }]),
      );
      await (await import("@/library/libraryHealth")).countLibraryHealth();
      const { withDuplicates, holdCount } = await import("./libraryHealthScenarios");
      await withDuplicates();
      await holdCount();
    },
  },
];
