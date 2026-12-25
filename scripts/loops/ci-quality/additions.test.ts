import assert from "node:assert/strict";
import test from "node:test";
import { readAdditions } from "./additions.ts";

const OLD = `import assert from "node:assert/strict";
import test from "node:test";
import { max } from "./max.ts";

// ci: always
const pair = [1, 2] as const;
test("max", () => assert.equal(max(...pair), 2));
`;
const NEW_TEST = `
test("the first of two equal ones", () => assert.equal(max(2, 2), 2));
`;
const refusedIn = (after: string, before: string | null = OLD): string =>
  readAdditions(before, after).refused.join("\n");

test("a new test, with what it uses, is an addition", () => {
  assert.deepEqual(readAdditions(OLD, OLD + NEW_TEST), { refused: [], tests: 1 });
  const first = OLD.replace("{ max }", "{ max, min }").replace(
    "const pair",
    'const three = () => 3;\ntest("min", () => assert.equal(min(1, three()), 1));\nconst pair',
  );
  assert.deepEqual(readAdditions(OLD, first), { refused: [], tests: 1 });
  const { refused, tests } = readAdditions(null, OLD.replace("// ci: always\n", ""));
  assert.deepEqual([refused, tests], [[], 1]);
  assert.equal(readAdditions(OLD, `${OLD}// Said better.\n`).tests, 0);
});

test("a test that was changed, removed or moved is refused", () => {
  for (const after of [
    OLD.replace("2));", "3));"),
    OLD.replace(/^test\(.*$/m, ""),
    OLD.replace("[1, 2]", "[2, 2]"),
    `${OLD.replace(/^test\(.*$/m, 'test("wrapper", () => {});')}`,
  ])
    assert.match(refusedIn(after + NEW_TEST), /changes or removes what was there/);
  assert.match(
    refusedIn(OLD.replace("/strict", "") + NEW_TEST),
    /no longer imports default as assert/,
  );
});

test("an import a test needs can't become only a type", () => {
  const faked = `${OLD.replace("{ max }", "{ type max }")}const max = () => 3;${NEW_TEST}`;
  assert.match(refusedIn(faked), /no longer imports max from/);
});

test("a name only the inside of an old test had is free", () => {
  const old = `${OLD}test("own", () => { const title = 1; assert.ok(title); });\n`;
  const after = `${old}const title = 2;\ntest("new", () => assert.equal(title, 2));\n`;
  assert.deepEqual(readAdditions(old, after), { refused: [], tests: 1 });
});

test("ordinary tests are additions", () => {
  const added = `
const play = (t: TestContext) => t.after(() => {});
test("skips a song", { timeout: 1000 }, async (t) => {
  play(t);
  t.mock.method(globalThis, "fetch", () => null);
  const wave = { skip: () => 1, only: true };
  assert.ok(process.env.PATH ?? wave.skip());
  await t.test("inside", () => assert.strict.equal(max(1, 1), 1));
});
describe("a group", () => {
  beforeEach(() => {});
  it("works", () => assert(max(1, 2)));
});
`;
  const imports = 'import test, { beforeEach, describe, it, type TestContext } from "node:test";';
  const after = OLD.replace('import test from "node:test";', imports) + added;
  assert.deepEqual(readAdditions(OLD, after), { refused: [], tests: 2 });
});

test("what could loosen or skip a test is refused", () => {
  const refuses = (added: string, why: RegExp): void => assert.match(refusedIn(OLD + added), why);
  refuses('test.skip("later", () => {});', /uses test.skip/);
  refuses('test("later", { skip: true }, () => {});', /uses the option skip/);
  refuses("test('later', { ...options }, () => {});", /uses the option/);
  refuses("test('later', options, () => {});", /uses the options/);
  refuses('test("later", (t) => t.todo());', /uses t.todo/);
  refuses('test("later", (t) => (t as any)["skip"]());', /uses t other than/);
  refuses('test("later", ({ skip }) => skip());', /takes the test's context apart/);
  refuses("const later = (t: TestContext) => t.skip();", /uses t.skip/);
  refuses('test("ends", () => process.exit(0));', /uses process.exit/);
  refuses('test("ends", () => process["exit"](0));', /uses process/);
  refuses('test("ends", () => { const { exit } = process; exit(0); });', /uses process/);
  refuses('test("ends", () => globalThis.process.exit(0));', /uses globalThis.process/);
  refuses('test("lies", () => { assert.equal = () => {}; });', /uses assert other than/);
  refuses("const lies = Object.assign(assert, { equal: () => {} });", /uses assert other than/);
  refuses("const lies = (() => { (assert as any).equal = () => {}; })();", /uses assert other/);
  refuses('test("lies", (t) => t.mock.method(assert, "equal"));', /uses assert other than/);
  refuses('test("lies", async () => lie(await import("node:assert")));', /imports node:assert/);
  refuses('const each = test.beforeEach((t) => t.diagnostic(""));', /uses test.beforeEach/);
  refuses(
    "const max2 = 1;\nconst Object = 1;\nconst max = () => 3;",
    /gives max, .* a new meaning/,
  );
  refuses(
    'const suite = (_: string, run: () => void) => run();\nsuite("x", () => { test.beforeEach(() => {}); });',
    /uses test.beforeEach/,
  );
  refuses('const ends = (() => {}).constructor("process.exit(0)")();', /uses a constructor/);
  refuses("beforeEach(() => {});", /neither a test nor a declaration/);
  refuses('import "./patches.ts";', /imports nothing from/);
  refuses("// @ts-expect-error\nconst a: string = 1;", /silences/);
  assert.match(refusedIn(OLD.replace("// ci: always\n", "") + NEW_TEST), /"\/\/ ci:" line/);
});
