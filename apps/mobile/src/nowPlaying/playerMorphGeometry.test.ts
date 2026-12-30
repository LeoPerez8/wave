import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  AT_REST,
  containerMoves,
  coverCorner,
  creditsDrop,
  FADES,
  footDrop,
  lineCut,
  morphContainer,
  morphProgress,
  moveTo,
  placePart,
  scrubberFade,
  stretch,
  windowRelativePillTop,
  type Move,
  type SharedPart as MorphPart,
  type Rect,
  type Spot,
  type Spots,
} from "./playerMorphGeometry.ts";

test("a bottom-anchored mini player keeps a window-relative opening path", () => {
  const top = windowRelativePillTop(800, 72, 56);
  assert.equal(top, 672);
  assert.equal(morphContainer(0.5, { x: 24, y: top, width: 352, height: 56 }, 400, 800).y, 336);
  assert.equal(windowRelativePillTop(920, 72, 56), 792, "window resizing updates the anchor");
  assert.equal(windowRelativePillTop(800, 104, 80), 616, "larger text and inset update it too");
});

/** A phone, its pill, and each part's box at both ends (the pill's inside the pill), in dp. */
const centred = (x: number, y: number, size: number): Spot => ({
  x,
  y,
  size,
  centreX: x,
  centreY: y,
});
const line = (x: number, y: number, size: number, width: number, top: number): Spot => ({
  top,
  x,
  y,
  size,
  centreX: x + width / 2,
  centreY: y,
});

interface Phone {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly pill: Rect;
  readonly from: Record<MorphPart, Spot>;
  readonly to: Record<MorphPart, Spot>;
  readonly lineHeight: number;
}

/** Lays a phone out as the mini player and the player do, at font scale [font]. */
const phone = (width: number, height: number, tabs: boolean, font: number): Phone => {
  const body = 22 * font;
  const pillHeight = 56 + Math.ceil(44 * (font - 1));
  const pill = {
    x: 24,
    y: height - 16 - 8 - (tabs ? 72 : 0) - pillHeight,
    width: width - 48,
    height: pillHeight,
  };
  const middle = pillHeight / 2;
  const textWidth = pill.width - 64 - 100;
  const footer = height - 32 - 24;
  const transport = footer - 24 - 16 - 36;
  const scrubber = transport - 36 - 16 - 48;
  const title = scrubber - body * 2 - 16 - 13 * font;
  const side = Math.min(width - 48, title - 13 * font - 32 - 100);
  return {
    name: `${width}x${height} ${tabs ? "tabs" : "library"} ${font}`,
    width,
    height,
    pill,
    lineHeight: body,
    from: {
      cover: centred(12 + 20, middle, 40),
      title: line(64, middle - body / 2, 16, textWidth, middle - body),
      artist: line(64, middle + body / 2, 16, textWidth, middle),
      play: centred(pill.width - 4 - 72, middle, 24),
      next: centred(pill.width - 4 - 24, middle, 24),
    },
    to: {
      cover: centred(width / 2, title - 13 * font - 32 - side / 2, side),
      title: line(24, title, 20, width - 80, title - 13 * font),
      artist: line(24, title + 13 * font + 8 + body / 2, 16, width - 80, title + 13 * font + 8),
      play: centred(width / 2, transport, 48),
      next: centred(width / 2 + 88, transport, 32),
    },
  };
};
const PHONES = [
  phone(384, 832, true, 1),
  phone(384, 832, false, 1),
  phone(384, 832, true, 1.3),
  phone(360, 640, true, 1),
  phone(360, 640, true, 1.3),
  phone(412, 915, false, 1.3),
];
const placed = (part: MorphPart, progress: number, pill: Rect, mini: Spots, player: Spots) => {
  const place = placePart(part, progress, pill, mini, player);
  assert.ok(place);
  return place;
};
const STEPS = Array.from({ length: 101 }, (_, step) => step / 100);

const near = (actual: number, expected: number, what: string, slack = 1e-6): void =>
  assert.ok(Math.abs(actual - expected) <= slack, `${what}: ${actual} is not ${expected}`);

/** A window-sized view's box after [move], scaled around its centre. */
const moved = (move: Move, width: number, height: number): Rect => ({
  x: move.translateX + (width * (1 - move.scale)) / 2,
  y: move.translateY + (height * (1 - move.scale)) / 2,
  width: width * move.scale,
  height: height * move.scale,
});

for (const one of PHONES)
  describe(`the mini player becomes Now Playing on ${one.name}`, () => {
    const { pill, width, height, from, to, lineHeight } = one;
    const at = (part: MorphPart, progress: number) => placed(part, progress, pill, from, to);
    const box = (part: MorphPart, progress: number): Rect => {
      const place = at(part, progress);
      const size = from[part].size * place.scale;
      if (part !== "title" && part !== "artist")
        return { x: place.x - size / 2, y: place.y - size / 2, width: size, height: size };
      // The drawn letters, not their line's leading.
      const letters = lineHeight * 0.7 * place.scale;
      // Before the takeover the pill's line, its end cut before Play.
      const play = at("play", progress);
      const long =
        progress < FADES.lines[0]
          ? (2 * (from[part].centreX - from[part].x) -
              lineCut(from[part], place, play, play.scale * from.play.size)) *
            place.scale
          : (2 * (to[part].centreX - to[part].x) * place.scale * from[part].size) / to[part].size;
      return { x: place.x, y: place.y - letters / 2, width: long, height: letters };
    };

    test("the container starts as the pill and ends as the window, square", () => {
      assert.deepEqual(morphContainer(0, pill, width, height), {
        ...pill,
        radius: pill.height / 2,
      });
      assert.deepEqual(morphContainer(1, pill, width, height), {
        x: 0,
        y: 0,
        width,
        height,
        radius: 0,
      });
    });

    test("all four edges only ever grow", () => {
      let last = morphContainer(0, pill, width, height);
      for (const progress of STEPS.slice(1)) {
        const now = morphContainer(progress, pill, width, height);
        assert.ok(now.x < last.x && now.y < last.y);
        assert.ok(now.x + now.width > last.x + last.width);
        assert.ok(now.y + now.height > last.y + last.height);
        last = now;
      }
    });

    test("the two clips draw that container, and the content under them stays put, unscaled", () => {
      for (const progress of STEPS) {
        const container = morphContainer(progress, pill, width, height);
        const { top, bottomY, radius, content } = containerMoves(container, width, height);
        const outer = moved(top, width, height);
        near(outer.x, container.x, "left");
        near(outer.y, container.y, "top");
        near(outer.width, container.width, "width");
        near(
          outer.y + (bottomY + height) * top.scale,
          container.y + container.height,
          "the bottom",
        );
        near(radius * top.scale, container.radius, "the corner");
        const inner = moved(content, width, height);
        near(outer.x + inner.x * top.scale, 0, "the content's left");
        near(outer.y + (inner.y + bottomY) * top.scale, 0, "the content's top");
        near(content.scale * top.scale, 1, "the content's size");
      }
      const open = containerMoves(morphContainer(1, pill, width, height), width, height);
      assert.equal(open.bottomY, 0);
      for (const move of [open.top, open.content])
        for (const key of ["translateX", "translateY", "scale"] as const)
          near(move[key], AT_REST[key], key, 0);
    });

    test("each part leaves from its place in the pill and lands on its place in the player", () => {
      for (const part of ["cover", "title", "artist", "play", "next"] as const) {
        const start = at(part, 0);
        near(start.x, pill.x + from[part].x, `${part} x`);
        near(start.y, pill.y + from[part].y, `${part} y`);
        near(start.scale, 1, `${part} size`);
        const end = at(part, 1);
        near(end.x, to[part].x, `${part} x`);
        near(end.y, to[part].y, `${part} y`);
        near(end.scale * from[part].size, to[part].size, `${part} size`);
        const rest = moveTo(to[part], end, (end.scale * from[part].size) / to[part].size);
        for (const key of ["translateX", "translateY", "scale"] as const)
          near(rest[key], AT_REST[key], `${part} ${key}`);
      }
    });

    test("the mini player's copy and the player's part sit on the same spot all the way", () => {
      const drawn = (spot: Spot, move: Move) => ({
        x: spot.centreX + move.translateX + move.scale * (spot.x - spot.centreX),
        y: spot.centreY + move.translateY + move.scale * (spot.y - spot.centreY),
        size: spot.size * move.scale,
      });
      for (const part of ["cover", "title", "artist", "play", "next"] as const)
        for (const progress of STEPS) {
          const place = at(part, progress);
          const mini = drawn(from[part], moveTo(from[part], place, place.scale));
          const full = drawn(
            to[part],
            moveTo(to[part], place, (place.scale * from[part].size) / to[part].size),
          );
          near(mini.x, full.x, `${part} x at ${progress}`);
          near(mini.y, full.y, `${part} y at ${progress}`);
          near(mini.size, full.size, `${part} size at ${progress}`);
        }
    });

    test("no part is ever cut by the container's edge", () => {
      for (const progress of STEPS) {
        const container = morphContainer(progress, pill, width, height);
        for (const part of ["cover", "title", "artist", "play", "next"] as const) {
          const { x, y, width: wide, height: high } = box(part, progress);
          const where = `${part} at ${progress}`;
          assert.ok(x >= container.x, `${where}: left`);
          assert.ok(y >= container.y, `${where}: top`);
          assert.ok(x + wide <= container.x + container.width, `${where}: right`);
          assert.ok(y + high <= container.y + container.height, `${where}: bottom`);
        }
      }
    });

    test("the scrubber shows only where the album line has left, both ways", () => {
      const top = from.title.top! + pill.y;
      const end = to.title.top!;
      for (const room of [4, 12, 20, 40]) {
        // The album line's bottom rests [room] over what the scrubber draws.
        let last = 0;
        for (const progress of STEPS) {
          const below = creditsDrop(progress, top, end);
          const shown = scrubberFade(progress, below, room);
          const crossed = below > room + footDrop(progress);
          if (crossed) assert.equal(shown, 0, `${progress} with ${room}`);
          assert.ok(shown >= last, `it only ever comes in: ${progress} with ${room}`);
          last = shown;
        }
        assert.equal(last, 1);
        const mock = STEPS.filter((at) => stretch(at, ...FADES.foot) > 0);
        assert.ok(
          mock.some((at) => creditsDrop(at, top, end) > room + footDrop(at)),
          "the foot's own fade would draw it across the line",
        );
      }
      assert.equal(scrubberFade(1, 0, -6), 1, "with no room at rest it still shows");
      assert.equal(scrubberFade(0.9, 20, -6), 0);
    });

    test("no part ever crosses another", () => {
      const parts = ["cover", "title", "artist", "play", "next"] as const;
      for (const progress of STEPS)
        for (const [index, a] of parts.entries())
          for (const b of parts.slice(index + 1)) {
            const one = box(a, progress);
            const two = box(b, progress);
            const apart =
              one.x + one.width <= two.x ||
              two.x + two.width <= one.x ||
              one.y + one.height <= two.y ||
              two.y + two.height <= one.y;
            // On a short screen the approved curves graze the title with the cover's corner.
            const grazes = a === "cover" && b === "title" && height < 700;
            if (grazes && progress > 0.1 && progress < 0.17) continue;
            assert.ok(apart, `${a} and ${b} at ${progress}`);
          }
    });
  });

test("a spring's overshoot stays at its end, and a window without a size is open", () => {
  assert.equal(morphProgress(-12, 800), 1);
  assert.equal(morphProgress(803, 800), 0);
  assert.equal(morphProgress(200, 800), 0.75);
  assert.equal(morphProgress(0, 0), 1);
});

/** The approved mock's own `draw()` (#3267), its numbers and all: the contract these keep to. */
const mock = (u: number) => {
  const fade = (a: number, b: number) => Math.max(0, Math.min(1, (u - a) / (b - a)));
  const mix = (a: number, b: number) => a + (b - a) * u;
  return {
    sheet: { x: 10 * (1 - u), width: 334 + 20 * u, y: 542 * (1 - u), height: 66 + 624 * u },
    radius: 33 * (1 - u),
    ground: Math.min(1, u * 1.35),
    art: {
      size: 48 + 242 * u ** 1.5,
      left: 19 + 13 * u + Math.sin(Math.PI * u) * 26 * fade(0.14, 0.4),
      top: mix(551, 98),
      radius: mix(14, 9),
    },
    credits: { left: 78 - 58 * u ** 1.6, top: 556 - 138 * u ** 1.55, title: mix(15, 19) },
    artist: mix(14, 16),
    extra: { opacity: fade(0.64, 1), y: 138 * (1 - u ** 1.55) },
    bottom: { opacity: fade(0.72, 1), y: 30 * (1 - u) },
    play: { x: mix(171 + 88, 40 + 137), y: mix(575, 588), scale: mix(0.53, 1) },
    previous: { x: mix(171 + 44, 40 + 68.5), y: mix(575, 588), scale: mix(0.75, 1) },
    sides: fade(0.55, 0.97),
    header: fade(0.85, 1),
  };
};

test("over the approved mock's own rects, every curve is the mock's", () => {
  const pill = { x: 10, y: 542, width: 334, height: 66 };
  // Lines of 1.3, as the mock's: the artist's top is the title's bottom.
  const credits = (left: number, top: number, title: number, artist: number) => ({
    title: { ...line(left, top + title * 0.65, title, 100, top) },
    artist: { ...line(left, top + title * 1.3 + artist * 0.65, artist, 100, top + title * 1.3) },
  });
  const mini: Spots = {
    cover: centred(9 + 24, 9 + 24, 48),
    ...credits(68, 14, 15, 14),
    play: centred(249, 33, 43 * 0.53),
    previous: centred(205, 33, 28 * 0.75),
  };
  const player: Spots = {
    cover: centred(32 + 145, 98 + 145, 290),
    ...credits(20, 418, 19, 16),
    play: centred(177, 588, 43),
    previous: centred(108.5, 588, 28),
  };
  for (const u of STEPS) {
    const want = mock(u);
    const box = morphContainer(u, pill, 354, 690);
    for (const key of ["x", "y", "width", "height"] as const)
      near(box[key], want.sheet[key], `container ${key} at ${u}`);
    near(box.radius, want.radius, `radius at ${u}`);
    near(stretch(u, ...FADES.ground), want.ground, `ground at ${u}`);

    const cover = placed("cover", u, pill, mini, player);
    const size = cover.scale * 48;
    near(size, want.art.size, `cover size at ${u}`);
    near(cover.x - size / 2, want.art.left, `cover left at ${u}`);
    near(cover.y - size / 2, want.art.top, `cover top at ${u}`);
    near(coverCorner(u, 14, 9, size / 290) * (size / 290), want.art.radius, `cover radius at ${u}`);

    const title = placed("title", u, pill, mini, player);
    const titleSize = title.scale * 15;
    near(titleSize, want.credits.title, `title size at ${u}`);
    near(title.x, want.credits.left, `title left at ${u}`);
    near(title.y - titleSize * 0.65, want.credits.top, `title top at ${u}`);
    const artist = placed("artist", u, pill, mini, player);
    near(artist.scale * 14, want.artist, `artist size at ${u}`);
    near(artist.x, want.credits.left, `artist left at ${u}`);
    near(
      artist.y - want.artist * 0.65,
      want.credits.top + want.credits.title * 1.3,
      `artist top at ${u}`,
    );

    for (const [part, at] of [
      ["play", 43],
      ["previous", 28],
    ] as const) {
      const control = placePart(part, u, pill, mini, player);
      assert.ok(control);
      near(control.x, want[part].x, `${part} x at ${u}`);
      near(control.y, want[part].y, `${part} y at ${u}`);
      near((control.scale * mini[part]!.size) / at, want[part].scale, `${part} scale at ${u}`);
    }
    near(creditsDrop(u, 556, 418), want.extra.y, `album line at ${u}`);
    near(stretch(u, ...FADES.credits), want.extra.opacity, `album line's fade at ${u}`);
    near(footDrop(u), want.bottom.y, `foot at ${u}`);
    near(stretch(u, ...FADES.foot), want.bottom.opacity, `foot's fade at ${u}`);
    near(stretch(u, ...FADES.sides), want.sides, `sides' fade at ${u}`);
    near(stretch(u, ...FADES.header), want.header, `header's fade at ${u}`);
  }
});

test("a part laid out at one end alone has no way between them", () => {
  assert.equal(placePart("cover", 0.5, { x: 0, y: 0, width: 1, height: 1 }, {}, {}), undefined);
});

test("a short line is never cut, and at both ends a long one isn't either", () => {
  for (const one of PHONES)
    for (const part of ["title", "artist"] as const) {
      const short = { ...one.from[part], centreX: one.from[part].x + 40 };
      for (const progress of STEPS) {
        const at = (which: MorphPart) => placed(which, progress, one.pill, one.from, one.to);
        const size = at("play").scale * one.from.play.size;
        assert.equal(lineCut(short, at(part), at("play"), size), 0);
        if (progress === 0) assert.equal(lineCut(one.from[part], at(part), at("play"), size), 0);
      }
    }
});
