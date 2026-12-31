import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";
import type { LoadedRecap } from "./Stats.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const lookup = { pending: true, ready: [] as (string | undefined)[] };
Object.assign(globalThis, { __recapPortrait: lookup });
const modules = [import.meta.resolve("./RecapPoster.tsx")] as const;
const [{ RecapPoster }] = await loadWithStubs<[typeof import("./RecapPoster.tsx")]>(
  [...modules],
  stubImports(modules, /^(?:react|@wave\/core)$/, {
    "react-native-svg": {
      Svg: '"svg"',
      Circle: '"circle"',
      Path: '"path"',
      Defs: '"defs"',
      LinearGradient: '"gradient"',
      Rect: '"rect"',
      Stop: '"stop"',
    },
    "@/components/WaveMark": { WaveMark: '"mark"' },
    "react-native": { View: '"view"', Image: '"image"' },
    "@/components/Text": { PlainText: '"text"' },
    "@/components/TextButton": { TextButton: '"button"' },
    "@/catalog/Artwork": { Artwork: '"art"' },
    "@/catalog/ArtistImage": { ArtistImage: '"portrait"' },
    "@wave/client/artworkUri": {
      artworkUri: '(item) => item.id === 23 ? undefined : "file://cover"',
    },
    "@/share/imageCapture": {
      ImageCaptureContext: `(await import(${JSON.stringify(import.meta.resolve("react"))})).createContext({
        lead: {onReady: uri => globalThis.__recapPortrait.ready.push(uri), retry: 0}
      })`,
      useCapturedImage: "() => undefined",
    },
    "./PlayedEntityViews": {
      usePlayedArtist: `(artist) => ({
        awaitingPhoto: artist.online && globalThis.__recapPortrait.pending,
        image: artist.online && !globalThis.__recapPortrait.pending ? { ...artist, imageUrl: 'https://portrait' } : artist
      })`,
    },
    "@/settings/artistPhotos": { useArtistPhotosEnabled: "() => true" },
    "./stationFlaps": {
      stationBoard: `(await import(${JSON.stringify(import.meta.resolve("./stationFlaps.ts"))})).stationBoard`,
    },
    "./StationBoard": {
      StationFlaps: `await (async () => {
        const { createElement } = await import(${JSON.stringify(import.meta.resolve("react"))});
        return ({ flaps }) =>
          createElement("text", null, flaps.map(({ faces }) => faces.at(-1)).join(""));
      })()`,
    },
    "./recapFields": {
      useRecapPosterTint: '() => ({ink: "#ffffff"})',
      useRecapFieldImage: '() => ({state: "failed"})',
    },
    "@/localisation/localisation": {
      useLocalisation: `await (async () => {
        const { catalogueOf } = await import(${JSON.stringify(import.meta.resolve("@wave/core"))});
        return () => ({ language: "pt-BR", strings: catalogueOf("pt-BR") });
      })()`,
    },
  }),
);

const recap = {
  period: { kind: "month", year: 2026, month: 5 },
  title: "May",
  highlights: { plays: 124, days: 14, months: [], songMinutes: 185, albumMinutes: 242 },
  slides: [
    {
      kind: "summary",
      minutes: 513,
      songs: [
        {
          item: { source: "library", track: { id: 23, title: "Soleil", artist: "Sol" } },
          countedPlays: 45,
        },
        {
          item: { source: "library", track: { id: 24, title: "Moon (Unplugged)", artist: "Sol" } },
          countedPlays: 32,
        },
      ],
      artists: [],
      genre: null,
    },
    { kind: "habits", peakHour: 21, peakWeekday: 6, longestStreakDays: 4 },
    {
      kind: "topAlbum",
      album: { item: { title: "Summer", albumArtist: "Sol" }, countedPlays: 52 },
    },
    {
      kind: "topArtists",
      artists: [{ item: { name: "Sol" }, countedPlays: 85, listenedMs: 3600000 }],
    },
  ],
} as unknown as LoadedRecap;

function poster(index: number, data = recap) {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      createElement(RecapPoster, {
        recap: data,
        index,
        width: 360,
        taste: {
          age: 38,
          decades: {
            bars: [
              { decade: 1990, plays: 100 },
              { decade: 2000, plays: 300 },
            ],
            strongest: 1,
            total: 401,
            percent: 75,
          },
        },
      }),
    );
  });
  const words = tree.root
    .findAll((node) => String(node.type) === "text")
    .map((node) => node.props.children)
    .join(" ");
  act(() => tree.unmount());
  return words;
}

test("a streaming-only artist on the Recap print gets the portrait shown in Stats", () => {
  const artist = { online: true, id: "sol", name: "Sol", thumbPath: null, artworkPath: null };
  const data = {
    ...recap,
    slides: [
      { kind: "topArtists", artists: [{ item: artist, countedPlays: 3, listenedMs: 10000 }] },
    ],
  } as unknown as LoadedRecap;
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(RecapPoster, { recap: data, index: 1, width: 360 }));
  });
  const portrait = () => tree.root.findByType("portrait" as never).props;
  assert.equal(portrait().awaitingPhoto, true);
  lookup.pending = false;
  act(() => tree.update(createElement(RecapPoster, { recap: { ...data }, index: 1, width: 360 })));
  assert.equal(portrait().awaitingPhoto, false);
  assert.equal(portrait().artist.imageUrl, "https://portrait");
  assert.deepEqual(lookup.ready, []);
  portrait().onReady(portrait().artist.imageUrl);
  assert.deepEqual(lookup.ready, ["https://portrait"]);
  act(() => tree.unmount());
});

test("the summary uses all plays and listening days, even with a single song and no genre", () => {
  assert.match(poster(0), /513.*124 reproduções.*Soleil.*Dias com música 14/);
});

test("the artist, song and album each get their own monthly counts and listening time", () => {
  assert.match(poster(1), /Seu artista do mês Sol Você ouviu por 1 h e 0 min. Reproduções 85/);
  assert.match(
    poster(2),
    /Sua faixa mais ouvida Soleil Sol Reproduções 45 Tempo ouvindo 3 h 05 min/,
  );
  assert.match(poster(5), /Seu álbum do mês Summer Sol Reproduções 52 Tempo ouvindo 4 h 02 min/);
});

test("the summary never borrows another album's picture for a missing cover", () => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(RecapPoster, { recap, index: 0, width: 360 }));
  });
  const art = tree.root.findByType("art" as never);
  assert.equal(art.props.identity.id, 23);
  assert.equal(art.props.uri, undefined);
  act(() => tree.unmount());
});

test("the top song poster compacts runners-up while keeping their full spoken titles", () => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(RecapPoster, { recap, index: 2, width: 360 }));
  });
  assert.equal(
    tree.root.findByProps({ accessibilityLabel: "Moon (Unplugged)" }).props.children,
    "Moon",
  );
  act(() => tree.unmount());
});

test("an enlarged artist or album starts as its poster's picture and can show the whole of it", () => {
  for (const [index, type] of [
    [1, "portrait"],
    [5, "art"],
  ] as const) {
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(
        createElement(RecapPoster, {
          recap,
          index,
          width: 360,
          onExpandCover: (render) => {
            tree.update(createElement("view", null, render(84, "cover"), render(500, "contain")));
          },
        }),
      );
    });
    assert.equal(tree.root.findByType(type as never).props.fit, "cover");
    const button = tree.root.findByType("button" as never);
    assert.equal(button.props.accessibilityLabel, "Ampliar capa");
    act(() => button.props.onPress());
    assert.deepEqual(
      tree.root.findAllByType(type as never).map(({ props }) => props.fit),
      ["cover", "contain"],
    );
    act(() => tree.unmount());
  }
});

test("only yearly habits name a leading month", () => {
  const month = poster(3);
  assert.match(month, /21 h Horário favorito Dia favorito SÁBADO Maior sequência 4 dias/);
  assert.doesNotMatch(month, /por mês/);
  const year = poster(3, {
    ...recap,
    period: { kind: "year", year: 2026 },
    highlights: { ...recap.highlights!, months: [50, 330, 133, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  });
  assert.match(year, /Fevereiro liderou com 330 minutos/);
});

test("a screen reader hears the hour and the day in words, not flap by flap", () => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(RecapPoster, { recap, index: 3, width: 360 }));
  });
  for (const words of ["21h", "Dia favorito, Sábado"])
    assert.equal(tree.root.findByProps({ accessibilityLabel: words }).props.accessible, true);
  act(() => tree.unmount());
});

test("musical age always prints its all-time scope and uses just the dated plays", () => {
  const age = poster(4);
  assert.match(
    age,
    /Sua idade musical 38 anos.*75% das reproduções com data conhecida são de músicas dos anos 2000.*401 reproduções com ano de lançamento.*Todo o período/,
  );
  assert.doesNotMatch(age, /Maio/);
});
