/**
 * Canvas mock (not shipped): Fujifilm-style film grain on the app's ground, under Teal + Gold
 * over Graphite. Grain is Gaussian, slightly blurred, with a coarser clump octave, one grain per
 * device pixel, held fixed to the screen so content scrolls over it. Only the ground carries it:
 * every element painted in the theme's background colour, and the large page-top gradients.
 * Covers, cards, text and the mini player stay clean.
 */
import { Storage } from "./kvStore";

/** Teal over Gold on Graphite: the former presets, read as custom colours by Core. */
const TEAL_GOLD_GRAPHITE = JSON.stringify({
  light: "fog",
  dark: "graphite",
  primary: "teal",
  secondary: "gold",
});

const TILE = 384;
/** `#grain=0.45` in the URL sets the strongest speck's opacity (0 turns it off). */
const hashGrain = Number(/grain=([\d.]+)/.exec(location.hash)?.[1] ?? NaN);
const STRENGTH = {
  amplitude: 30,
  clump: 0.5,
  blur: 0.7,
  maxAlpha: Number.isFinite(hashGrain) ? hashGrain : 0.42,
};

const random = (seed: number) => {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
};

const gaussian = (next: () => number): number => {
  let u = 0;
  while (u === 0) u = next();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next());
};

const field = (size: number, next: () => number): HTMLCanvasElement => {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d")!;
  const image = context.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const value = 128 + gaussian(next) * 42;
    image.data[i * 4] = image.data[i * 4 + 1] = image.data[i * 4 + 2] = value;
    image.data[i * 4 + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  return canvas;
};

/** A tile of grain as light and dark specks over transparency, so it reads on near-black. */
const grainTile = (): string => {
  const next = random(7);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = TILE;
  const context = canvas.getContext("2d")!;
  context.filter = `blur(${STRENGTH.blur}px)`;
  context.drawImage(field(TILE, next), 0, 0);
  context.filter = "none";
  context.globalAlpha = STRENGTH.clump;
  context.drawImage(field(TILE / 4, next), 0, 0, TILE, TILE);
  const image = context.getImageData(0, 0, TILE, TILE);
  for (let i = 0; i < image.data.length; i += 4) {
    const deviation = (((image.data[i] ?? 128) - 128) * STRENGTH.amplitude) / 22 / 128;
    const tone = deviation > 0 ? 255 : 0;
    image.data[i] = image.data[i + 1] = image.data[i + 2] = tone;
    // Light specks carry the grain on Graphite; dark ones read in the midtones.
    const weight = deviation > 0 ? 1 : 0.8;
    image.data[i + 3] = Math.min(1, Math.abs(deviation) * weight) * STRENGTH.maxAlpha * 255;
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL();
};

const rgb = (hex: string): string => {
  const value = parseInt(hex.trim().slice(1), 16);
  return `rgb(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255})`;
};

export const seedFilmGrainTheme = (): void =>
  Storage.setItemSync("settings.theme", TEAL_GOLD_GRAPHITE);

/** Lays the grain on the ground as screens mount; a mock, so it simply rescans. */
export const startFilmGrain = (): void => {
  const url = `url(${grainTile()})`;
  const size = `${TILE / (window.devicePixelRatio || 1)}px`;
  const root = document.getElementById("root");
  if (root === null) return;
  const pass = () => {
    const ground = getComputedStyle(document.documentElement).getPropertyValue(
      "--color-background",
    );
    if (ground === "") return;
    const groundRgb = rgb(ground);
    for (const element of root.querySelectorAll<HTMLElement>("div")) {
      const style = getComputedStyle(element);
      const images = style.backgroundImage;
      if (images.includes("data:image")) continue;
      const isGround = style.backgroundColor === groundRgb && element.offsetWidth >= 300;
      const isPageTop = images.includes("gradient") && element.offsetWidth >= 300;
      if (!isGround && !isPageTop) continue;
      const layers = images === "none" ? [] : [images];
      element.style.backgroundImage = [url, ...layers].join(", ");
      element.style.backgroundSize = [size, ...layers.map(() => "100% 100%")].join(", ");
      element.style.backgroundRepeat = ["repeat", ...layers.map(() => "no-repeat")].join(", ");
      element.style.backgroundAttachment = ["fixed", ...layers.map(() => "scroll")].join(", ");
    }
  };
  setInterval(pass, 400);
};
