import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = readFileSync(new URL("./DjScreen.tsx", import.meta.url), "utf8");
const search = readFileSync(new URL("./DjSearch.tsx", import.meta.url), "utf8");

test("DJ puts its search entry point in the bottom bar", () => {
  const bottomBar = source.slice(source.indexOf('accessibilityRole="toolbar"'));

  assert.ok(bottomBar);
  assert.match(bottomBar, /IconButton[\s\S]*?icon=\{IconSearch\}/);
  assert.match(
    bottomBar,
    /size=\{BAR\}[\s\S]*?iconSize=\{ICON\.button\.size\}[\s\S]*?strokeWidth=\{ICON\.button\.stroke\}/,
  );
  assert.match(bottomBar, /label=\{strings\.dj\.search\}/);
  assert.match(bottomBar, /state !== undefined \|\| opening\?\.kind === "nothing"/);
  assert.match(source, /\{!searching && \(\s*<Animated\.View[\s\S]*?accessibilityRole="toolbar"/);
  assert.match(bottomBar, /className="absolute flex-row items-center"/);
  assert.match(search, /autoFocus/);
});

test("DJ's bottom bar is three shapes: Search and Adjust circles, and a filled Play pill", () => {
  const bottomBar = source.slice(source.indexOf('accessibilityRole="toolbar"'));

  assert.equal(
    bottomBar.match(/<Glass backdropId=\{BACKDROP\.dj\} cornerRadius=\{fullRadius\(BAR\)\} \/>/g)
      ?.length,
    2,
  );
  assert.match(bottomBar, /accessibilityLabel=\{strings\.dj\.adjustSummary\(summary\)\}/);
  assert.match(bottomBar, /shown=\{changed\}/);
  assert.match(bottomBar, /idle \? "bg-fill" : "bg-accent"/);
  assert.match(bottomBar, /accessibilityLabel=\{loading \? strings\.dj\.starting : play\}/);
  assert.doesNotMatch(bottomBar, /\{summary\}/);
});

test("DJ draws artists only, with a floating glass bar and a stacked header", () => {
  assert.doesNotMatch(source, /AlbumTile|GenreTile/);
  assert.match(source, /<ScreenHeader title=\{strings\.dj\.title\}/);
  assert.match(source, /djClearSelection\(current\)/);
  assert.match(source, /djRemembered\.subscribe\([\s\S]*?djSelectionRestored\(current, tiles\)/);
  assert.match(source, /nativeID=\{BACKDROP\.dj\}[\s\S]*?accessibilityRole="toolbar"/);
  assert.match(source, /<Glass backdropId=\{BACKDROP\.dj\}/);
  assert.match(source, /loading \? \(\s*<ActivityIndicator size="small" color=\{color\}/);
  assert.match(source, /variant="text"[\s\S]*?labelVariant=\{\{ variant: "body"/);
  assert.match(source, /router\.back\(\);[\s\S]*?openNowPlaying\(\)/);
  assert.match(search, /const SCOPE: YtSearchScope = \{ artistsOnly: true \}/);
  assert.match(search, /skip: \(hit\) => hit\.kind !== "artist"/);
  assert.doesNotMatch(search, /AlbumCardRow|searchAlbums/);
});

test("DJ names its neutral mode switch Artists and Jam", () => {
  const switcher = source.slice(
    source.indexOf("<SegmentedControl<DjMode>"),
    source.indexOf("/>", source.indexOf("<SegmentedControl<DjMode>")),
  );

  assert.match(switcher, /neutral="screen"/);
  assert.match(switcher, /strings\.dj\.modeDj/);
  assert.match(switcher, /strings\.dj\.modeJam/);
});
