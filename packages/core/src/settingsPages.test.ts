import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  SETTINGS_PAGES,
  aboutWavePages,
  accountsSummary,
  catalogueOf,
  dislikedSongsSummary,
  downloadsSummary,
  settingsGroups,
  visibleSettingsPages,
  queuedDownloadCounts,
  type Catalogue,
  type SpotifySession,
  type WaveSession,
  type YtSession,
} from "./index.ts";

const YT_SIGNED_IN: YtSession = {
  status: "signedIn",
  account: { name: "Leo Perez", email: "leo@gmail.com", photoUrl: null },
};
const WAVE_SIGNED_IN: WaveSession = {
  status: "signedIn",
  account: { email: "leo@gmail.com", name: "Leo", photoUrl: null },
};
const YT_SIGNED_OUT: YtSession = { status: "signedOut" };
const WAVE_SIGNED_OUT: WaveSession = { status: "signedOut" };

describe("Settings pages", () => {
  test("a fresh install hides Developer and revealing it adds only its row, above Version History and About Wave", () => {
    assert.deepEqual(
      visibleSettingsPages().map(({ page }) => page),
      [
        "library",
        "appearance",
        "touchAndMotion",
        "layout",
        "swipeActions",
        "playback",
        "history",
        "followedArtists",
        "dislikedSongs",
        "lyricsAndTags",
        "downloads",
        "accounts",
        "versionHistory",
        "about",
      ],
    );
    assert.deepEqual(visibleSettingsPages(true), SETTINGS_PAGES);
    assert.deepEqual(visibleSettingsPages(false), visibleSettingsPages());
  });
});

describe("Settings' groups", () => {
  const membership = (catalogue?: Catalogue) =>
    settingsGroups(catalogue).map(({ heading, pages }) => [heading, pages.map(({ page }) => page)]);

  test("the root lists Listening, Appearance and Account under their lines, then About Wave alone", () => {
    assert.deepEqual(membership(), [
      [
        "Listening",
        ["playback", "lyricsAndTags", "downloads", "swipeActions", "dislikedSongs", "history"],
      ],
      ["Appearance", ["appearance", "touchAndMotion", "layout"]],
      ["Account", ["accounts", "library"]],
      [null, ["about"]],
    ]);
  });

  test("Version History and Developer live under About Wave, never on the root", () => {
    const root = settingsGroups().flatMap(({ pages }) => pages.map(({ page }) => page));
    assert.ok(!root.includes("versionHistory"));
    assert.ok(!root.includes("developer"));
  });

  test("the lines and the pages read in Portuguese", () => {
    assert.deepEqual(
      settingsGroups(catalogueOf("pt-BR")).map(({ heading, pages }) => [
        heading,
        pages.map(({ title }) => title),
      ]),
      [
        [
          "Escuta",
          [
            "Reprodução",
            "Letras e tags",
            "Downloads",
            "Ações de deslizar",
            "Músicas de que não gostei",
            "Histórico de ouvidas",
          ],
        ],
        ["Aparência", ["Aparência", "Toque e movimento", "Layout"]],
        ["Conta", ["Contas", "Biblioteca"]],
        [null, ["Sobre o Wave"]],
      ],
    );
  });
});

describe("the About Wave page", () => {
  test("lists Version History, and Developer under it once this phone turned it on", () => {
    assert.deepEqual(
      aboutWavePages().map(({ page, route }) => [page, route]),
      [["versionHistory", "/settings/version-history"]],
    );
    assert.deepEqual(
      aboutWavePages(true).map(({ page, route }) => [page, route]),
      [
        ["versionHistory", "/settings/version-history"],
        ["developer", "/settings/developer"],
      ],
    );
    assert.deepEqual(
      aboutWavePages(true, catalogueOf("pt-BR")).map(({ title }) => title),
      ["Histórico de versões", "Desenvolvedor"],
    );
  });
});

const en = catalogueOf("en");
const ptBR = catalogueOf("pt-BR");

describe("the Disliked songs page", () => {
  test("is named in both languages", () => {
    const title = (catalogue: Catalogue): string | undefined =>
      visibleSettingsPages(false, catalogue).find(({ page }) => page === "dislikedSongs")?.title;
    assert.equal(title(en), "Disliked songs");
    assert.equal(title(ptBR), "Músicas de que não gostei");
  });

  test("its row counts the disliked songs, and says nothing with none", () => {
    assert.equal(dislikedSongsSummary(0), null);
    assert.equal(dislikedSongsSummary(1), "1 song");
    assert.equal(dislikedSongsSummary(1200), "1,200 songs");
    assert.equal(dislikedSongsSummary(3, ptBR), "3 músicas");
  });
});

describe("Accounts row summary", () => {
  test("names the YT Music account it's signed into", () => {
    assert.equal(accountsSummary(YT_SIGNED_IN, WAVE_SIGNED_OUT), "YT Music: Leo Perez");
  });

  test("names the Wave account by its name, or its email when Google gave none", () => {
    assert.equal(accountsSummary(YT_SIGNED_OUT, WAVE_SIGNED_IN), "Wave: Leo");
    assert.equal(
      accountsSummary(YT_SIGNED_OUT, {
        status: "signedIn",
        account: { email: "leo@gmail.com", name: null, photoUrl: null },
      }),
      "Wave: leo@gmail.com",
    );
  });

  test("signed into both, it names YT Music's first", () => {
    assert.equal(accountsSummary(YT_SIGNED_IN, WAVE_SIGNED_IN), "YT Music: Leo Perez · Wave: Leo");
  });

  test("names the Spotify account between YT Music's and Wave's", () => {
    const spotify: SpotifySession = {
      status: "signedIn",
      account: { name: "leo.perez", photoUrl: null },
    };
    assert.equal(accountsSummary(YT_SIGNED_OUT, WAVE_SIGNED_OUT, spotify), "Spotify: leo.perez");
    assert.equal(
      accountsSummary(YT_SIGNED_IN, WAVE_SIGNED_IN, spotify),
      "YT Music: Leo Perez · Spotify: leo.perez · Wave: Leo",
    );
    assert.equal(
      accountsSummary(YT_SIGNED_OUT, WAVE_SIGNED_OUT, { status: "expired", account: null }),
      null,
    );
  });

  test("an expired or ended session isn't named, and with nothing signed in there's no summary", () => {
    assert.equal(accountsSummary(YT_SIGNED_OUT, WAVE_SIGNED_OUT), null);
    assert.equal(
      accountsSummary(
        { status: "expired", account: { name: "Leo Perez", email: null, photoUrl: null } },
        { status: "ended", account: null },
      ),
      null,
    );
  });
});

describe("the Downloads row's line", () => {
  test("counts the songs whose download failed, and says nothing while none has", () => {
    assert.equal(downloadsSummary(0), null);
    assert.equal(downloadsSummary(1), "1 song failed");
    assert.equal(downloadsSummary(1200), "1,200 songs failed");
  });

  test("says how many songs are on their way while any are, ahead of the failures", () => {
    const job = (videoId: string, phase: "queued" | "transferring") => ({
      id: videoId,
      song: {
        videoId,
        title: videoId,
        artists: [],
        album: null,
        durationMs: null,
        artworkUrl: null,
        explicit: false,
      },
      phase,
    });
    const queued = queuedDownloadCounts([
      job("a", "transferring"),
      job("b", "transferring"),
      ...["c", "d", "e", "f", "g"].map((id) => job(id, "queued")),
    ]);
    assert.equal(downloadsSummary(0, queued), "2 downloading · 5 waiting");
    assert.equal(downloadsSummary(3, queued), "2 downloading · 5 waiting · 3 songs failed");
    assert.equal(downloadsSummary(1, { downloading: 0, saving: 0, waiting: 0 }), "1 song failed");
  });
});
