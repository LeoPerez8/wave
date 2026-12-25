import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { unusedStrings } from "./unused-strings.ts";

const CATALOGUE = `
  export const en = {
    home: { title: "Home", hello: (name: string) => "Hello " + name },
    moods: { calm: "Calm", loud: "Loud" },
  };
  export type Catalogue = typeof en;`;

/** What the check finds in a project whose app is [app], with [catalogue] as its English. */
const check = (
  t: TestContext,
  app: string,
  {
    catalogue = CATALOGUE,
    others = {},
    exempt = {},
    files = {},
  }: {
    catalogue?: string;
    others?: Record<string, string>;
    exempt?: Record<string, string>;
    files?: Record<string, string>;
  } = {},
) => {
  const root = mkdtempSync(join(tmpdir(), "wave-unused-strings-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const all = {
    "tsconfig.json": JSON.stringify({
      compilerOptions: {
        strict: true,
        noEmit: true,
        module: "nodenext",
        allowImportingTsExtensions: true,
        types: [],
      },
      include: ["**/*.ts"],
    }),
    "packages/core/src/catalogueEn.ts": catalogue,
    "app.ts": `import { en, type Catalogue } from "./packages/core/src/catalogueEn.ts";\n${app}`,
    ...files,
  };
  for (const [name, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return unusedStrings(root, ["tsconfig.json"], others, exempt);
};

const HOME = "export const home = [en.home.title, en.home.hello('Ana')];";
const MOODS = "export const moods = [en.moods.calm, en.moods.loud];";

test("an entry nothing reads is named, even when its name is read off something else", (t) => {
  const { unused } = check(
    t,
    `${HOME} export const calm = en.moods.calm;
     export const other = (sound: { loud: boolean }) => sound.loud;`,
  );
  assert.deepEqual(unused, ["moods.loud"]);
});

test("a computed name reads each entry it can be, and no other", (t) => {
  assert.deepEqual(
    check(t, `${HOME} export const mood = (key: keyof Catalogue["moods"]) => en.moods[key];`)
      .unused,
    [],
  );
  assert.deepEqual(check(t, `${HOME} export const mood = (key: "calm") => en.moods[key];`).unused, [
    "moods.loud",
  ]);
});

test("destructuring and spreading read an entry", (t) => {
  const { unused } = check(
    t,
    `const { title, hello } = en.home; export const home = [title, hello];
     export const moods = { id: 1, ...en.moods };`,
  );
  assert.deepEqual(unused, []);
});

test("a group passed as another type is read through that type", (t) => {
  const { unused } = check(
    t,
    `${HOME} const words = (text: { readonly calm: string }) => text.calm;
     export const mood = words(en.moods);`,
  );
  assert.deepEqual(unused, ["moods.loud"]);
});

test("a song's optional members don't read a group that shares one name", (t) => {
  const { unused } = check(
    t,
    `${MOODS} export const hello = en.home.hello;
     export const line = (song: { title?: string; artist?: string }) => song.title;`,
  );
  assert.deepEqual(unused, ["home.title"]);
});

test("a variable holding one of two groups alike reads both", (t) => {
  const { unused } = check(
    t,
    `export const line = (many: boolean) => { const where = many ? en.a : en.b; return where.one; };`,
    {
      catalogue: `export const en = { a: { one: "A" }, b: { one: "B" } }; export type Catalogue = typeof en;`,
    },
  );
  assert.deepEqual(unused, []);
});

test("a test or the translation alone doesn't read an entry", (t) => {
  const read = `import { en } from "./packages/core/src/catalogueEn.ts"; export const loud = en.moods.loud;`;
  const { unused } = check(t, `${HOME} export const calm = en.moods.calm;`, {
    files: { "app.test.ts": read, "wordsPtBr.ts": read },
  });
  assert.deepEqual(unused, ["moods.loud"]);
});

test("native code reads the native group by key or resource, and JavaScript the file it imports", (t) => {
  const catalogue = `export const en = { native: { save: "Save", tapToOpen: "Tap", gone: "Gone" }, home: { title: "Home", old: "Old" } };
    export type Catalogue = typeof en;`;
  const { unused } = check(t, "", {
    catalogue,
    others: {
      "Save.kt": 'NativeText.get("save")',
      "tile.xml": 'android:label="@string/wave_taptoopen"',
      "import.js": 'import { en } from "./src/catalogue/catalogueEn.ts"; write(en.home.title);',
    },
  });
  assert.deepEqual(unused, ["native.gone", "home.old"]);
});

test("an exemption covers its entry or group, and one nothing needs is reported", (t) => {
  assert.deepEqual(check(t, HOME, { exempt: { moods: "why" } }), {
    unused: [],
    staleExemptions: [],
  });
  assert.deepEqual(check(t, `${HOME} ${MOODS}`, { exempt: { "moods.calm": "why" } }), {
    unused: [],
    staleExemptions: ["moods.calm"],
  });
});
