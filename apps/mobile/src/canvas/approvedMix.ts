import { storedDiscoverMixes, type DiscoverMixes } from "@wave/core";
import { Storage } from "./kvStore";
import { madeUpPicture } from "./madeUpPicture";

/** Seed before the router imports the saved mixes setting. */
export const seedDiscoverMix = (): void => {
  const mix: DiscoverMixes = {
    builtAt: Date.now(),
    playSeeds: false,
    mixes: [
      {
        id: "artist:violet-lamp",
        seed: { kind: "artist", name: "Violet Lamp", from: "chart" },
        songs: Array.from({ length: 14 }, (_, at) => ({
          videoId: `canvasMix${10 + at}`,
          title: ["Soft Morning", "Paper Boats", "Window Light", "Harbor Radio"][at % 4]!,
          artists: [["Violet Lamp", "Night Ferry", "The Harbor Lights", "Ana Moura Lins"][at % 4]!],
          album: null,
          albumId: null,
          durationMs: 180_000,
          artworkUrl: madeUpPicture(at),
          explicit: false,
        })),
      },
    ],
  };
  Storage.setItemSync("home.discoverMixes", storedDiscoverMixes(mix));
};
