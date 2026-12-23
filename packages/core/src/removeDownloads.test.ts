import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  confirmedRemoval,
  downloadsRemoval,
  removeDownloadsAlert,
  removeDownloadsLine,
  type DownloadedSong,
} from "./index.ts";

/** A download nothing keeps. */
const song = (id: number, patch: Partial<DownloadedSong> = {}): DownloadedSong => ({
  id,
  path: `/Music/${id}.m4a`,
  title: `Song ${id}`,
  sizeBytes: 4_000_000,
  inAnotherPlaylist: false,
  starred: false,
  onYouTubeMusic: true,
  ...patch,
});

const songs = (from: number, count: number, patch: Partial<DownloadedSong> = {}) =>
  Array.from({ length: count }, (_, index) => song(from + index, patch));

const goes = (list: readonly DownloadedSong[]) => downloadsRemoval(list).goes.map(({ id }) => id);

describe("what Remove Downloads takes", () => {
  test("a download nothing keeps goes, and its size is what is freed", () => {
    const removal = downloadsRemoval([song(1), song(2, { sizeBytes: 6_000_000 })]);
    assert.deepEqual(
      removal.goes.map(({ id }) => id),
      [1, 2],
    );
    assert.equal(removal.bytes, 10_000_000);
    assert.deepEqual([removal.kept, removal.onlyHere], [0, 0]);
  });

  test("each reason alone keeps a song, and the size leaves it out", () => {
    const cases: [Partial<DownloadedSong>, kept: number, onlyHere: number][] = [
      [{ inAnotherPlaylist: true }, 1, 0],
      [{ starred: true }, 1, 0],
      [{ onYouTubeMusic: false }, 0, 1],
    ];
    for (const [patch, kept, onlyHere] of cases) {
      const removal = downloadsRemoval([song(1, patch), song(2)]);
      assert.deepEqual(
        removal.goes.map(({ id }) => id),
        [2],
        JSON.stringify(patch),
      );
      assert.equal(removal.bytes, 4_000_000);
      assert.deepEqual([removal.kept, removal.onlyHere], [kept, onlyHere]);
    }
  });

  test("each unknown alone keeps a song", () => {
    assert.deepEqual(
      goes([
        song(1, { inAnotherPlaylist: null }),
        song(2, { starred: null }),
        song(3, { onYouTubeMusic: null }),
      ]),
      [],
    );
  });

  test("a song goes only for one of every combination of answers, and is counted once", () => {
    const answers = [true, false, null];
    for (const inAnotherPlaylist of answers)
      for (const starred of answers)
        for (const onYouTubeMusic of answers) {
          const facts = { inAnotherPlaylist, starred, onYouTubeMusic };
          const removal = downloadsRemoval([song(1, facts)]);
          const removed =
            inAnotherPlaylist === false && starred === false && onYouTubeMusic === true;
          assert.equal(removal.goes.length, removed ? 1 : 0, JSON.stringify(facts));
          assert.equal(removal.goes.length + removal.kept + removal.onlyHere, 1);
        }
  });

  test("a song listed twice is one download", () => {
    const removal = downloadsRemoval([song(1), song(1)]);
    assert.equal(removal.goes.length, 1);
    assert.equal(removal.bytes, 4_000_000);
  });
});

describe("what the confirmation removes", () => {
  const asked = downloadsRemoval([song(1), song(2), song(3), song(4), song(5)]);
  const confirmed = (now: readonly DownloadedSong[]) =>
    confirmedRemoval(asked, downloadsRemoval(now)).map(({ id }) => id);

  test("what was asked about, while nothing changed", () => {
    assert.deepEqual(confirmed([song(1), song(2), song(3), song(4), song(5)]), [1, 2, 3, 4, 5]);
  });

  test("a song starred, added to another playlist, unlinked from YouTube Music or gone from the list meanwhile stays", () => {
    assert.deepEqual(
      confirmed([
        song(1, { starred: true }),
        song(2, { inAnotherPlaylist: true }),
        song(3, { onYouTubeMusic: false }),
        song(4),
      ]),
      [4],
    );
  });

  test("a song whose file was replaced meanwhile stays, and one the question didn't count is never added", () => {
    assert.deepEqual(confirmed([song(1, { path: "/Music/new.flac" }), song(2), song(9)]), [2]);
  });
});

describe("what Remove Downloads says", () => {
  const online = { list: "playlist", online: true, ytMusic: true } as const;
  const mixed = downloadsRemoval([
    ...songs(1, 59),
    ...songs(100, 6, { inAnotherPlaylist: true }),
    ...songs(200, 5, { starred: true }),
    ...songs(300, 3, { onYouTubeMusic: false }),
  ]);

  test("the approved question: the space, where the songs stay, and how many stay on the phone and why", () => {
    assert.deepEqual(removeDownloadsAlert(mixed, online, "pt-BR"), {
      title: "Remover 59 downloads?",
      message:
        "Libera 236 MB. As músicas saem da Biblioteca, mas continuam na playlist e tocam online. Ficam no celular 11 que estão em outra playlist ou nas Favoritas e 3 que não existem no YouTube Music.",
      action: { label: "Remover", destructive: true },
    });
    assert.deepEqual(removeDownloadsAlert(mixed, online, "en"), {
      title: "Remove 59 downloads?",
      message:
        "Frees 236 MB. The songs leave your Library, but stay in the playlist and play online. Staying on your phone: 11 that are in another playlist or in Favorites and 3 that aren't on YouTube Music.",
      action: { label: "Remove", destructive: true },
    });
    assert.equal(removeDownloadsLine(mixed, "pt-BR"), "236 MB");
  });

  test("one song reads as one, and with none staying nothing is said of it", () => {
    const one = downloadsRemoval([song(1)]);
    assert.equal(removeDownloadsAlert(one, online, "en").title, "Remove 1 download?");
    assert.equal(
      removeDownloadsAlert(one, online, "pt-BR").message,
      "Libera 4 MB. A música sai da Biblioteca, mas continua na playlist e toca online.",
    );
    // A YouTube Music playlist asks as a Library one does.
    assert.equal(
      removeDownloadsAlert(one, { ...online, list: "ytPlaylist" }, "en").message,
      "Frees 4 MB. The song leaves your Library, but stays in the playlist and plays online.",
    );
    const staying = downloadsRemoval([song(1), song(2, { onYouTubeMusic: false })]);
    assert.match(
      removeDownloadsAlert(staying, online, "pt-BR").message,
      /Fica no celular 1 que não existe no YouTube Music\.$/,
    );
  });

  test("an album's songs leave the Library, and any playlist keeps one", () => {
    const { message } = removeDownloadsAlert(mixed, { ...online, list: "album" }, "en");
    assert.match(message, /The songs leave your Library and play online\./);
    assert.match(message, /11 that are in a playlist or in Favorites/);
    const streamed = removeDownloadsAlert(mixed, { ...online, list: "ytPlaylist" }, "en").message;
    assert.match(
      streamed,
      /leave your Library, but stay in the playlist .* 11 that are in a playlist or in Favorites/,
    );
  });

  test("offline or with YT Music off it also says they won't play until that changes", () => {
    const message = (state: { online: boolean; ytMusic: boolean }, language: "en" | "pt-BR") =>
      removeDownloadsAlert(mixed, { list: "playlist", ...state }, language).message;
    assert.match(
      message({ online: false, ytMusic: true }, "en"),
      /You're offline, so they won't play until you're back online\.$/,
    );
    assert.match(message({ online: false, ytMusic: true }, "pt-BR"), /Você está offline: /);
    assert.match(
      message({ online: true, ytMusic: false }, "en"),
      /YT Music is off, so they won't play until you turn it on in Settings\.$/,
    );
    assert.match(
      message({ online: true, ytMusic: false }, "pt-BR"),
      /O YT Music está desativado: /,
    );
    // Both at once: turning YT Music on alone wouldn't bring them back.
    assert.match(
      message({ online: false, ytMusic: false }, "en"),
      /YT Music is off and you're offline, so they won't play until you turn it on in Settings and you're back online\.$/,
    );
    assert.match(
      message({ online: false, ytMusic: false }, "pt-BR"),
      /O YT Music está desativado e você está offline: elas só voltam a tocar quando você o ativar nos Ajustes e a conexão voltar\.$/,
    );
  });

  test("with nothing to remove it is a message, not a question, and the entry says so", () => {
    const nothing = downloadsRemoval([
      song(1, { starred: true }),
      song(2, { onYouTubeMusic: false }),
    ]);
    assert.deepEqual(removeDownloadsAlert(nothing, { ...online, online: false }, "en"), {
      title: "Nothing to remove",
      message:
        "Staying on your phone: 1 that is in another playlist or in Favorites and 1 that isn't on YouTube Music.",
    });
    assert.equal(removeDownloadsLine(nothing, "pt-BR"), "Nada para remover");
    assert.equal(removeDownloadsAlert(downloadsRemoval([]), online, "en").action, undefined);
  });
});
