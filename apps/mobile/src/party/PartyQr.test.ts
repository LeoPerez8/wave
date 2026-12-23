import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { beforeEach, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { catalogueOf, type NowPlayingScreen } from "@wave/core";
import { iconStubs, loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

const LINK = "http://192.168.0.1:8080/f/m5WQ8sbK3dTq0LxZ7fPa2w";

interface Drawn {
  readonly width: number;
  readonly height: number;
  /** Each pixel's colour, `#rrggbb`. */
  readonly pixels: readonly string[];
}

const fixture = {
  strings: catalogueOf("en"),
  platform: { OS: "android", Version: 31 },
  awake: [] as boolean[],
  copied: [] as string[],
  toasts: [] as string[],
  logs: [] as string[],
  drawn: [] as Drawn[],
  shared: [] as { path: string; title: string; text: string | null }[],
  copy: async (_text: string): Promise<void> => {},
  write: async (name: string): Promise<string> => `/cache/${name}`,
  open: async (): Promise<void> => {},
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, partyQrFixture: fixture });

const react = JSON.stringify(import.meta.resolve("react"));
const [qr, store] = await loadWithStubs<
  [typeof import("./PartyQr.tsx"), typeof import("./party.ts")]
>([import.meta.resolve("./PartyQr.tsx"), import.meta.resolve("./party.ts")], {
  ...nativeStubs("android"),
  "react-native": stubModule(
    'export const View="view", Platform=globalThis.partyQrFixture.platform, AppState={currentState:"active",addEventListener:()=>({remove(){}})};',
  ),
  "@/native/waveNative": stubModule(`
    const fixture = globalThis.partyQrFixture;
    export const WaveNative = {
      partyScreenAwake: on => fixture.awake.push(on),
      writeClipboardText: async (label, text) => {
        await fixture.copy(text);
        fixture.copied.push(text);
      },
    };
  `),
  "@/native/waveShare": stubModule(`
    const fixture = globalThis.partyQrFixture;
    export const WaveShare = {
      writeImage: (base64, name) => fixture.write(name),
      shareImage: async (path, title, text) => {
        await fixture.open();
        fixture.shared.push({ path, title, text });
      },
    };
  `),
  // A raster surface, enough to read back what a camera would see.
  "@shopify/react-native-skia": stubModule(`
    const fixture = globalThis.partyQrFixture;
    export const ImageFormat = { PNG: 4 };
    export const makeImageFromView = async () => null;
    export const Skia = {
      Color: colour => colour,
      XYWHRect: (x, y, width, height) => ({ x, y, width, height }),
      Paint: () => ({
        setColor(colour) { this.colour = colour; }, setAntiAlias() {}, dispose() {},
      }),
      Surface: { Make: (width, height) => {
        const pixels = Array(width * height).fill("transparent");
        return {
          getCanvas: () => ({
            clear: colour => pixels.fill(colour),
            drawRect: (rect, paint) => {
              for (let y = rect.y; y < rect.y + rect.height; y++)
                pixels.fill(paint.colour, y * width + rect.x, y * width + rect.x + rect.width);
            },
          }),
          flush() {}, dispose() {},
          makeImageSnapshot: () => ({
            encodeToBase64: () => { fixture.drawn.push({ width, height, pixels }); return "png"; },
            dispose() {},
          }),
        };
      } },
    };
  `),
  "expo-constants": stubModule("export default {}"),
  "@/log/appLog": stubModule(
    "export const appLog=(level,tag,line)=>globalThis.partyQrFixture.logs.push(line)",
  ),
  "@/overlay/toast": stubModule(
    "export const showToast=async line=>{globalThis.partyQrFixture.toasts.push(line)}",
  ),
  "@/playback/Queue": stubModule("export const queueState={}"),
  "@/components/Text": stubModule('export const Text="text"'),
  "@/components/TextButton": stubModule(`
    import { createElement } from ${react};
    export const TextButton = ({ children, ...props }) => createElement("button", props);
  `),
  "@/motion/Press": stubModule('export const Press="press"'),
  "@/localisation/localisation": stubModule(
    "export const currentLocalisation=()=>globalThis.partyQrFixture, useLocalisation=currentLocalisation",
  ),
  "@/overlay/alert": stubModule("export const confirmAction=()=>false"),
  "./partyServer": stubModule("export const finishParty=()=>{}, closePartyServer=()=>{}"),
  "react-native-svg": stubModule('export default "svg"; export const Path="path", Rect="rect"'),
  ...iconStubs({ IconCopy: "copy", IconShare: "share" }),
});

beforeEach(() => {
  fixture.platform.Version = 31;
  for (const list of ["awake", "copied", "toasts", "logs", "drawn", "shared"] as const)
    fixture[list].length = 0;
  fixture.copy = async () => {};
  fixture.write = async (name) => `/cache/${name}`;
  fixture.open = async () => {};
  store.startParty({ kind: "wifi", name: "Casa", address: "192.168.0.1" }, LINK.slice(26), 8080);
});

const page = (value: NowPlayingScreen | null) =>
  createElement(
    store.PartyCoverScreen,
    { value },
    createElement(qr.PartyQrCover, { party: store.partyState.get()!, size: 312 }),
  );

const card = (): ReactTestRenderer => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(page("player"));
  });
  return tree;
};

const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

const tapCopy = async (tree: ReactTestRenderer) => {
  (tree.root.findByType("press" as never).props as { onPress: () => void }).onPress();
  await settled();
};

const button = (tree: ReactTestRenderer, label: string) =>
  tree.root
    .findAllByType("button" as never)
    .map((each) => each.props as { label: string; onPress: () => void })
    .find((each) => each.label === label)!;

const tapShare = async (tree: ReactTestRenderer) => {
  button(tree, "Share").onPress();
  await settled();
};

test("only a visible QR keeps the screen awake across Queue, Related and collapse", () => {
  const tree = card();
  const { awake } = fixture;
  for (const hidden of ["queue", "related", null] as const) {
    act(() => tree.update(page(hidden)));
    assert.equal(awake.at(-1), false);
    act(() => tree.update(page("player")));
    assert.equal(awake.at(-1), true);
  }
  act(() => tree.unmount());
  assert.deepEqual(awake, [true, false, true, false, true, false, true, false]);
});

test("the link field shows the address and copies it whole", async () => {
  const tree = card();
  const field = tree.root.findByType("press" as never);
  assert.equal(field.findByType("text" as never).props["children"], LINK.slice("http://".length));
  await tapCopy(tree);
  assert.deepEqual(fixture.copied, [LINK]);
  assert.deepEqual(fixture.toasts, ["Link copied"]);
});

test("Android 13 confirms the copy itself, so Wave doesn't say it again", async () => {
  fixture.platform.Version = 33;
  await tapCopy(card());
  assert.deepEqual(fixture.copied, [LINK]);
  assert.deepEqual(fixture.toasts, []);
});

test("a copy that fails says so and keeps the link out of the log", async () => {
  fixture.copy = async (text) => {
    throw new Error(`No clipboard for ${text}`);
  };
  await tapCopy(card());
  assert.deepEqual(fixture.toasts, ["Couldn't copy the link"]);
  assert.equal(fixture.logs.length, 1);
  assert.doesNotMatch(fixture.logs[0]!, /m5WQ8sbK3dTq0LxZ7fPa2w/);
});

test("Share hands over the link and a light QR image with its quiet zone", async () => {
  await tapShare(card());
  assert.equal(fixture.shared.length, 1);
  assert.equal(fixture.shared[0]!.text, LINK);
  assert.doesNotMatch(fixture.shared[0]!.path, /m5WQ8sbK3dTq0LxZ7fPa2w/);
  assert.deepEqual(fixture.toasts, []);

  const { width, height, pixels } = fixture.drawn[0]!;
  // This address takes a version 4 code: 33 modules, and 4 of quiet zone on each side.
  const module = width / 41;
  assert.equal(width, height);
  assert.ok(Number.isInteger(module) && module >= 16, `${module} px a module`);
  const dark = (x: number, y: number): boolean => {
    const colour = pixels[Math.floor((y + 0.5) * module) * width + Math.floor((x + 0.5) * module)]!;
    return Number.parseInt(colour.slice(1, 3), 16) < 0x40;
  };
  for (let i = 0; i < 41; i++)
    for (const edge of [0, 1, 2, 3, 37, 38, 39, 40]) {
      assert.equal(dark(i, edge), false);
      assert.equal(dark(edge, i), false);
    }
  const row = (y: number, x: number) =>
    Array.from({ length: 7 }, (_, i) => (dark(x + i, y) ? "#" : ".")).join("");
  for (const [x, y] of [
    [4, 4],
    [30, 4],
    [4, 30],
  ] as const)
    assert.deepEqual(
      Array.from({ length: 7 }, (_, i) => row(y + i, x)),
      ["#######", "#.....#", "#.###.#", "#.###.#", "#.###.#", "#.....#", "#######"],
    );
});

test("a share that fails says so and keeps the link out of the log", async () => {
  fixture.open = async () => {
    throw new Error(`No app takes ${LINK}`);
  };
  await tapShare(card());
  assert.deepEqual(fixture.toasts, ["Couldn't share the image"]);
  assert.equal(fixture.logs.length, 1);
  assert.doesNotMatch(fixture.logs[0]!, /m5WQ8sbK3dTq0LxZ7fPa2w/);
});

test("two quick taps on Share open one sheet, and it can be shared again", async () => {
  const tree = card();
  button(tree, "Share").onPress();
  await tapShare(tree);
  assert.equal(fixture.shared.length, 1);
  await tapShare(tree);
  assert.equal(fixture.shared.length, 2);
});

test("a party that ends before the sheet opens isn't shared", async () => {
  fixture.write = async (name) => {
    store.endParty();
    return `/cache/${name}`;
  };
  await tapShare(card());
  assert.deepEqual(fixture.shared, []);
  assert.deepEqual(fixture.toasts, []);
});

test("Show Cover brings the cover back, and each action has its name", () => {
  const tree = card();
  assert.equal(
    tree.root.findByType("press" as never).props["accessibilityLabel"],
    "Copy the party's link for guests on the Wi-Fi Casa",
  );
  assert.ok(button(tree, "End"));
  button(tree, "Show Cover").onPress();
  assert.equal(store.partyState.get()!.qrShown, false);
});

test("the card's text grows only as far as its line holds it, in both languages", async () => {
  const mobile = createRequire(import.meta.url);
  const skia = createRequire(mobile.resolve("@shopify/react-native-skia/package.json"));
  const kit = await skia("canvaskit-wasm")();
  const inter = readFileSync(
    mobile.resolve("@expo-google-fonts/inter/500Medium/Inter_500Medium.ttf"),
  );
  const face = kit.Typeface.MakeFreeTypeFaceFromData(new Uint8Array(inter).buffer);
  // Widths are whole pixels, so a large size keeps the fractions of an em.
  const font = new kit.Font(face, 1000);
  const ems = (text: string): number =>
    font
      .getGlyphWidths(font.getGlyphIDs(text))
      .reduce((sum: number, each: number) => sum + each / 1000, 0);
  const tree = card();
  const inner = 312 - 2 * 12;
  // At this size the text is 15 dp, and the last row also holds Share's icon and three gaps.
  const room = {
    lead: inner / 15 / tree.root.findAllByType("text" as never)[0]!.props["maxFontSizeMultiplier"],
    row:
      (inner - 20 - 6 - 2 * 12) /
      15 /
      tree.root.findAllByType("button" as never)[0]!.props["labelProps"].maxFontSizeMultiplier,
  };
  for (const language of ["en", "pt-BR"] as const) {
    const { party, share } = catalogueOf(language);
    const lead = ems(party.qrLead);
    const row = [party.end, party.showCover, share.share].reduce((sum, word) => sum + ems(word), 0);
    assert.ok(lead > 10 && lead <= room.lead, `${language}: LEAD_EMS must be at least ${lead}`);
    assert.ok(row > 5 && row <= room.row, `${language}: ROW_EMS must be at least ${row}`);
  }
});
