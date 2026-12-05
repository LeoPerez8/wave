/**
 * Desktop tests only; never imported by the app. Loads a module twice, as
 * written and as the React Compiler builds it for a release
 * (on by default, docs/performance/728-react-compiler.md), so a test
 * can check both behave the same. Only that module is compiled; what it
 * imports loads as written.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

/** A module from [source], for a stub. */
export const stubModule = (source: string): string =>
  `data:text/javascript,${encodeURIComponent(source)}`;

/**
 * Stubs for Tabler icons, which the app imports one module each (#1592): [icons] maps an icon's
 * name to the host component it renders as.
 */
export const iconStubs = (icons: Readonly<Record<string, string>>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(icons).map(([name, host]) => [
      `@tabler/icons-react-native/${name}`,
      stubModule(`export default ${JSON.stringify(host)};`),
    ]),
  );

type Hooks = Parameters<typeof registerHooks>[0];
type ResolveHook = NonNullable<Hooks["resolve"]>;

/** The app's `src/`, which `@/` imports resolve to. */
export const appSrc = new URL("../", import.meta.url);

/**
 * Registers [resolve] and [load], with [stubs] replacing imports by specifier first and each
 * `@/` import resolved to `src/` ([suffix] after its path) before [resolve] sees it.
 */
export const registerStubHooks = (
  stubs: Readonly<Record<string, string>>,
  suffix: string,
  { resolve, load }: { readonly resolve: ResolveHook; readonly load: Hooks["load"] },
) =>
  registerHooks({
    resolve: (specifier, context, nextResolve) => {
      const stub = stubs[specifier];
      if (stub !== undefined) return { url: stub, shortCircuit: true };
      const aliased = specifier.startsWith("@/")
        ? new URL(`${specifier.slice(2)}${suffix}`, appSrc).href
        : specifier;
      return resolve(aliased, context, nextResolve);
    },
    load,
  });

interface Babel {
  readonly transformSync: (
    code: string,
    options: Record<string, unknown>,
  ) => { readonly code?: string | null } | null;
}

// Babel and the compiler babel-preset-expo runs; neither is a direct dependency.
const expoRequire = createRequire(createRequire(import.meta.url).resolve("expo/package.json"));
const presetRequire = createRequire(expoRequire.resolve("babel-preset-expo"));

const compile = (path: string, mayOptOut: boolean): string => {
  const babel = presetRequire("@babel/core") as Babel;
  const output = babel.transformSync(readFileSync(path, "utf8"), {
    filename: path,
    babelrc: false,
    configFile: false,
    plugins: [
      [presetRequire.resolve("@babel/plugin-syntax-typescript"), { isTSX: path.endsWith(".tsx") }],
      [
        presetRequire.resolve("babel-plugin-react-compiler"),
        // babel-preset-expo's release options, except that a function the compiler
        // can't build fails the test instead of staying as written.
        { target: "19", panicThreshold: "all_errors" },
      ],
    ],
  });
  const code = output?.code ?? "";
  if (!mayOptOut) assert.ok(code.includes("react/compiler-runtime"), `the compiler built ${path}`);
  return code;
};

/**
 * [url] as written and compiled. [stubs] replace imports by specifier (an
 * exact `@/…` or relative one, or a package); `@/` imports resolve to `src/`.
 */
export const reactCompilerBuilds = async <M>(
  url: string,
  stubs: Readonly<Record<string, string>> = {},
  /** True for a module whose functions all opt out ("use no memo"), which the compiler leaves as written. */
  mayOptOut = false,
): Promise<Readonly<Record<"as written" | "compiled", M>>> => {
  const hooks = registerStubHooks(stubs, ".ts", {
    resolve: (specifier, context, nextResolve) =>
      nextResolve(
        specifier.startsWith(".") && existsSync(new URL(`${specifier}.ts`, context.parentURL))
          ? `${specifier}.ts`
          : specifier,
        context,
      ),
    load(loaded, context, nextLoad) {
      if (loaded !== `${url}?compiled`) return nextLoad(loaded, context);
      return {
        format: "module-typescript",
        source: compile(fileURLToPath(url), mayOptOut),
        shortCircuit: true,
      };
    },
  });
  try {
    return {
      "as written": (await import(url)) as M,
      compiled: (await import(`${url}?compiled`)) as M,
    };
  } finally {
    hooks.deregister();
  }
};
