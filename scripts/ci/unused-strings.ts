// Fails on a catalogue entry nothing reads (docs/unused-strings-check.md).
//   node scripts/ci/unused-strings.ts
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  isBindingElement,
  isElementAccessExpression,
  isIdentifier,
  isPropertyAccessExpression,
  isSpreadAssignment,
  type Node,
} from "typescript/unstable/ast";
import {
  API,
  type Checker,
  type Project,
  type Symbol,
  SymbolFlags,
  type Type,
} from "typescript/unstable/sync";

/** An entry or a whole group the check can't see being read, and why it is. */
export const EXEMPT: Readonly<Record<string, string>> = {
  lyricsLanguages:
    "read by the language code Google answers with (`lyricsTranslationLanguageName`)",
  "party.partyFull": "read by the answer's kind in the guests' page (`partyGuest.js`)",
};

/** The TypeScript projects that read the catalogue; Core and the client load with each. */
const PROJECTS = [
  "apps/mobile/tsconfig.json",
  "apps/desktop/tsconfig.json",
  "apps/desktop/tsconfig.web.json",
  "scripts/perf/tsconfig.json",
];

const ENGLISH = /\/core\/src\/(?:catalogue\/\w+|catalogue)En\.ts$/i;
const TEST_OR_TRANSLATION = /\.(?:test|spec)\.tsx?$|PtBr\.ts$|\.d\.ts$/;

interface Entry {
  readonly path: string;
  readonly name: string;
  /** The path of the group it is in, "" for the catalogue itself. */
  readonly group: string;
  /** Where English declares it: one declaration, whatever type or alias it is read through. */
  readonly declared: string;
  readonly file: string;
}

/** Where [symbol] is declared in the English catalogue, if it is an entry. */
const declaredAt = (symbol: Symbol | undefined): string[] =>
  (symbol?.declarations ?? [])
    .filter(({ path }) => ENGLISH.test(path))
    .map(({ path, index }) => `${path}#${index}`);

/** [type]'s entries, or none for a phrase: a string, a list or a function. */
const groupEntries = (checker: Checker, type: Type): readonly Symbol[] =>
  type.isObjectType() &&
  checker.getSignaturesOfType(type, 0).length === 0 &&
  !checker.isArrayLikeType(type)
    ? checker.getPropertiesOfType(type)
    : [];

const catalogueType = ({ program, checker }: Project): Type => {
  const name = program
    .getSourceFileNames()
    .find((file) => file.endsWith("/core/src/catalogueEn.ts"));
  const source = name === undefined ? undefined : program.getSourceFile(name);
  const module = source && checker.getSymbolAtLocation(source);
  const en = module && checker.getMemberInModuleExports(module, "en");
  const type = en && checker.getTypeOfSymbol(en);
  if (!type) throw new Error("No `en` in packages/core/src/catalogueEn.ts.");
  return type;
};

const readEntries = (checker: Checker, type: Type, group = ""): Entry[] =>
  groupEntries(checker, type).flatMap((symbol) => {
    const path = group === "" ? symbol.name : `${group}.${symbol.name}`;
    const inside = readEntries(checker, checker.getTypeOfSymbol(symbol)!, path);
    if (inside.length > 0) return inside;
    const [declared] = declaredAt(symbol);
    const file = symbol.valueDeclaration?.path ?? "";
    return declared === undefined
      ? []
      : [{ path, name: symbol.name, group, declared, file: file.replace(/^.*\//, "") }];
  });

interface NameRead {
  readonly at: Node;
  readonly name: string;
  /** What it is read from. */
  readonly from: Node;
  /** Written after its own group's name, as in `library.album`. */
  readonly direct: boolean;
}

interface Reads {
  /** `group.name` */
  readonly names: NameRead[];
  /** `const { name } = group`, and `group[key]` with a null name and its key in `at`. */
  readonly others: { readonly at: Node; readonly name: string | null; readonly from: Node }[];
  /** The `group` of `...group` in an object. */
  readonly spreads: Node[];
}

/** What [project]'s files read that could be an entry, tests and files in [seen] left out. */
const readsIn = ({ program }: Project, entries: readonly Entry[], seen: Set<string>): Reads => {
  const names = new Set(entries.map(({ name }) => name));
  const direct = new Set(entries.map(({ path }) => path.split(".").slice(-2).join(".")));
  const reads: Reads = { names: [], others: [], spreads: [] };
  const visit = (node: Node): void => {
    if (isPropertyAccessExpression(node)) {
      const { name, expression: from } = node;
      if (names.has(name.text))
        reads.names.push({
          at: name,
          name: name.text,
          from,
          direct: direct.has(`${writtenName(from)}.${name.text}`),
        });
    } else if (isBindingElement(node)) {
      const name = node.propertyName ?? node.name;
      if (name && isIdentifier(name) && names.has(name.text))
        reads.others.push({ at: name, name: name.text, from: node.parent });
    } else if (isElementAccessExpression(node))
      reads.others.push({ at: node.argumentExpression, name: null, from: node.expression });
    else if (isSpreadAssignment(node)) reads.spreads.push(node.expression);
    node.forEachChild(visit);
  };
  for (const file of program.getSourceFileNames()) {
    if (seen.has(file) || file.includes("/node_modules/") || TEST_OR_TRANSLATION.test(file))
      continue;
    seen.add(file);
    const source = program.getSourceFile(file);
    if (source) visit(source);
  }
  return reads;
};

/** The keys [index] can hold, or null when only running the code would tell. */
const keysOf = (index: Type | undefined): ReadonlySet<string> | null => {
  const types = index?.isUnionType() ? (index.getTypes() ?? []) : index ? [index] : [];
  const keys = types.flatMap((type) => (type.isStringLiteralType() ? [type.value] : []));
  return types.length > 0 && keys.length === types.length ? new Set(keys) : null;
};

const groupType = (checker: Checker, catalogue: Type, path: string): Type | undefined =>
  path
    .split(".")
    .filter(Boolean)
    .reduce<Type | undefined>((type, name) => {
      const symbol = type && checker.getPropertyOfType(type, name);
      return symbol && checker.getTypeOfSymbol(symbol);
    }, catalogue);

/** The last name [node] is written with: `library` in `strings.library`. */
const writtenName = (node: Node): string | undefined =>
  isIdentifier(node) ? node.text : isPropertyAccessExpression(node) ? node.name.text : undefined;

/**
 * A read off a type a group can be handed over as: one of its own, or a variable's that holds one
 * of several groups, whose type names only one of them when they are alike.
 */
interface HandedRead {
  readonly from: Node;
  readonly keys: ReadonlySet<string>;
}

/** Removes from [unread] what [project] reads off the catalogue, and returns its other reads. */
const crossOffReads = (
  { checker }: Project,
  unread: Map<string, Entry>,
  reads: Reads,
): readonly HandedRead[] => {
  const handed: HandedRead[] = [];
  const crossOff = (symbol: Symbol | undefined): boolean => {
    const declared = declaredAt(symbol);
    for (const each of declared) unread.delete(each);
    return declared.length > 0;
  };
  const crossOffNames = (names: readonly NameRead[]): void =>
    checker.getSymbolAtLocation(names.map(({ at }) => at)).forEach((symbol, i) => {
      const { name, from, direct } = names[i]!;
      if (!crossOff(symbol) || (!direct && isIdentifier(from)))
        handed.push({ from, keys: new Set([name]) });
    });

  // Most entries are read as `library.album`. Asking about those first leaves few names to look
  // for among every other `.album`, which is most of the check's time.
  crossOffNames(reads.names.filter(({ direct }) => direct));
  const left = new Set([...unread.values()].map(({ name }) => name));
  crossOffNames(reads.names.filter(({ name, direct }) => !direct && left.has(name)));

  const members = new Map<Type, readonly Symbol[] | null>();
  /** The entries of the group [type] is: none for any other type, null for a list. */
  const entriesOf = (type: Type): readonly Symbol[] | null => {
    const known = members.get(type);
    if (known !== undefined) return known;
    const object = checker.getNonNullableType(type);
    const own =
      !object || checker.isArrayLikeType(object)
        ? null
        : checker.getPropertiesOfType(object).filter((symbol) => declaredAt(symbol).length > 0);
    members.set(type, own);
    return own;
  };
  const others = reads.others.filter(({ name }) => name === null || left.has(name));
  const types = checker.getTypeAtLocation(others.map(({ from }) => from));
  const indexes = checker.getTypeAtLocation(others.map(({ at }) => at));
  others.forEach(({ name, from }, i) => {
    const own = types[i] && entriesOf(types[i]);
    if (!own) return;
    const keys = name === null ? keysOf(indexes[i]) : new Set([name]);
    // A key only known at run time can name any entry of the group.
    for (const symbol of own) if (keys === null || keys.has(symbol.name)) crossOff(symbol);
    if (keys !== null && (own.length === 0 || isIdentifier(from))) handed.push({ from, keys });
  });
  // `{ id, ...periods[id] }` reads the whole group.
  checker.getTypeAtLocation(reads.spreads).forEach((type) => {
    if (type) entriesOf(type)?.forEach(crossOff);
  });

  return handed;
};

/**
 * Removes from [unread] what [project] reads off a group passed as another type
 * (`words: { readonly disc: … }`): an entry whose name is read off a type its group fits.
 */
const crossOffHanded = (
  project: Project,
  unread: Map<string, Entry>,
  handed: readonly HandedRead[],
): void => {
  const { checker } = project;
  const catalogue = catalogueType(project);
  const groups = Map.groupBy(unread.values(), ({ group }) => group);
  for (const [path, entries] of groups) {
    const group = groupType(checker, catalogue, path);
    if (!group) continue;
    const wanted = handed.filter(({ keys }) => entries.some(({ name }) => keys.has(name)));
    const owners = checker.getTypeAtLocation(wanted.map(({ from }) => from));
    const fits = new Map<Type, boolean>();
    owners.forEach((found, i) => {
      const owner = found && checker.getNonNullableType(found);
      if (!owner?.isObjectType()) return;
      const fit = fits.get(owner) ?? fitsAs(checker, group, owner);
      fits.set(owner, fit);
      if (!fit) return;
      for (const { name, declared } of entries)
        if (
          unread.has(declared) &&
          wanted[i]!.keys.has(name) &&
          holdsPhrase(checker, owner, group, name)
        )
          unread.delete(declared);
    });
  }
};

/**
 * Whether [group] can be handed over as [owner]. TypeScript takes any one shared name for a type
 * whose members are all optional (a song's), so that type has to have every entry.
 */
const fitsAs = (checker: Checker, group: Type, owner: Type): boolean => {
  if (!checker.isTypeAssignableTo(group, owner)) return false;
  const members = checker.getPropertiesOfType(owner);
  if (members.some(({ flags }) => (flags & SymbolFlags.Optional) === 0)) return true;
  const names = new Set(members.map(({ name }) => name));
  return checker.getPropertiesOfType(group).every(({ name }) => names.has(name));
};

/** Whether [owner]'s [name] is a phrase like [group]'s: `unknown` in a parsed answer isn't one. */
const holdsPhrase = (checker: Checker, owner: Type, group: Type, name: string): boolean => {
  const [held, phrase] = [owner, group].map((type) => {
    const symbol = checker.getPropertyOfType(type, name);
    const found = symbol && checker.getTypeOfSymbol(symbol);
    return found && checker.getNonNullableType(found);
  });
  return held !== undefined && phrase !== undefined && checker.isTypeAssignableTo(held, phrase);
};

/** What code outside TypeScript's projects reads: a file's path and its text. */
export type OtherSources = Readonly<Record<string, string>>;

/**
 * Whether [text], a file no project holds, names [entry]: JavaScript that imports the entry's
 * file, or native code reading `NativeText` by key and the `wave_…` resources made from it
 * (`apps/mobile/plugins/nativeText.ts`).
 */
const namedOutside = ({ path, name, file }: Entry, text: string): boolean =>
  path.startsWith("native.")
    ? text.includes(`"${name}"`) || text.includes(`string/wave_${name.toLowerCase()}`)
    : text.toLowerCase().includes(`/catalogue/${file.toLowerCase()}`) &&
      new RegExp(`\\b${name}\\b`).test(text);

/** The paths of the catalogue's entries that nothing reads, and of the exemptions nothing needs. */
export const unusedStrings = (
  root: string,
  projects: readonly string[],
  others: OtherSources,
  exempt: Readonly<Record<string, string>> = {},
): { readonly unused: string[]; readonly staleExemptions: string[] } => {
  const api = new API({ cwd: root });
  try {
    const configs = projects.map((path) => resolve(root, path).replaceAll("\\", "/"));
    const snapshot = api.updateSnapshot({ openProjects: configs });
    const opened = configs.map((config) => {
      const project = snapshot.getProject(config);
      if (!project) throw new Error(`TypeScript can't open ${config}.`);
      return project;
    });
    const entries = readEntries(opened[0]!.checker, catalogueType(opened[0]!));
    const unread = new Map(entries.map((entry) => [entry.declared, entry]));
    const seen = new Set<string>();
    const handed = opened.map((project) =>
      crossOffReads(project, unread, readsIn(project, entries, seen)),
    );
    const texts = Object.values(others);
    for (const [declared, entry] of unread)
      if (texts.some((text) => namedOutside(entry, text))) unread.delete(declared);
    const exemptions = Object.keys(exempt);
    const covering = ({ path }: Entry) =>
      exemptions.find((key) => path === key || path.startsWith(`${key}.`));
    const needed = new Set<string>();
    for (const [declared, entry] of unread) {
      const exemption = covering(entry);
      if (exemption === undefined) continue;
      needed.add(exemption);
      unread.delete(declared);
    }
    opened.forEach((project, i) => crossOffHanded(project, unread, handed[i]!));
    return {
      unused: [...unread.values()].map(({ path }) => path),
      staleExemptions: exemptions.filter((key) => !needed.has(key)),
    };
  } finally {
    api.close();
  }
};

/** Tracked JavaScript that imports the catalogue, and the native code beside `NativeText`. */
const otherSources = (root: string): OtherSources =>
  Object.fromEntries(
    execFileSync("git", ["ls-files", "*.js", "*.cjs", "*.mjs", "*.kt", "*.java", "*.xml"], {
      cwd: root,
      encoding: "utf8",
      windowsHide: true,
    })
      .split("\n")
      .filter(
        (file) => file && !/\.(?:test|spec)\.|\/src\/test\/|\/NativeCatalogue\.kt$/.test(file),
      )
      .map((file) => [file, readFileSync(join(root, file), "utf8")] as const)
      .filter(([, text]) => /\/catalogue\/|NativeText|string\/wave_/.test(text)),
  );

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const { unused, staleExemptions } = unusedStrings(root, PROJECTS, otherSources(root), EXEMPT);
  for (const path of unused)
    console.error(`${path}: nothing reads this string; remove it from both catalogues.`);
  for (const path of staleExemptions)
    console.error(`${path}: the exemption in scripts/ci/unused-strings.ts isn't needed.`);
  if (unused.length + staleExemptions.length > 0) process.exitCode = 1;
  else console.log("Every catalogue string is read.");
}
