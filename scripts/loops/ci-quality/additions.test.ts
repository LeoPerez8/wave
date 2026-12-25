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
    /no longer imports default assert/,
  );
});

test("what could loosen or skip a test is refused", () => {
  const refuses = (added: string, why: RegExp): void => assert.match(refusedIn(OLD + added), why);
  refuses('test.skip("later", () => {});', /uses "skip"/);
  refuses('test("later", { skip: true }, () => {});', /uses "skip"/);
  refuses('test("later", (t) => t.todo());', /uses "todo"/);
  refuses('test("ends", () => process.exit(0));', /uses process.exit/);
  refuses('test("lies", () => { assert.equal = () => {}; });', /replaces an assertion/);
  refuses("beforeEach(() => {});", /neither a test nor a declaration/);
  refuses('import "./patches.ts";', /imports nothing from/);
  refuses("// @ts-expect-error\nconst a: string = 1;", /silences/);
  assert.match(refusedIn(OLD.replace("// ci: always\n", "") + NEW_TEST), /"\/\/ ci:" line/);
});
