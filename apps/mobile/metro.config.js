const { getDefaultConfig } = require("expo/metro-config");
const path = require("node:path");
const { withUniwindConfig } = require("uniwind/metro");

/** @type {import("expo/metro-config").MetroConfig} */
require("./scripts/partyPage.cjs")();
const config = getDefaultConfig(__dirname);
config.resolver.assetExts.push("wasm");

// Server-only, and only for the canvas: provider requests and disk files never enter either app
// bundle, and no other Metro run (an Android release bundle included) loads canvas scripts.
if (process.env.WAVE_CANVAS === "1") {
  const { createArtworkProxy } = require("./scripts/canvas/artworkProxy.ts");
  const artworkProxy = createArtworkProxy({
    snapshot: path.join(__dirname, "public/canvas/data/wave.db"),
    directory: path.join(__dirname, ".canvas-cache"),
  });
  const enhanceMiddleware = config.server.enhanceMiddleware;
  config.server.enhanceMiddleware = (middleware, server) => {
    const original = enhanceMiddleware?.(middleware, server) ?? middleware;
    return (req, res, next) => void artworkProxy(req, res, () => original(req, res, next));
  };
}

// Inline requires (#727): a module loads where one of its imports is first read, not when the
// module importing it loads, so what the first screen doesn't use waits for its first use.
const getTransformOptions = config.transformer.getTransformOptions;
config.transformer.getTransformOptions = async (...args) => {
  const options = await getTransformOptions(...args);
  return { ...options, transform: { ...options.transform, inlineRequires: true } };
};

const MODULE_TIMING =
  process.env.EXPO_PUBLIC_WAVE_PERF === "1" && process.env.EXPO_PUBLIC_WAVE_PERF_MODULES === "1";

// React's commits reach the JS block log through a hook its renderer finds as it loads, so the
// hook goes in before every module (#1531, reactCommitHook.js).
const getPolyfills = config.serializer.getPolyfills;
config.serializer.getPolyfills = (options) => {
  const polyfills = getPolyfills(options);
  if (!options.platform) return polyfills;
  const hooks = [...polyfills, path.join(__dirname, "reactCommitHook.js")];
  return MODULE_TIMING ? [...hooks, path.join(__dirname, "moduleInitTiming.js")] : hooks;
};

// Module initialisation timing (#1592), for measuring only: `moduleInitTiming.js` times every
// module's factory, and the module ids' paths go to `WAVE_MODULE_IDS` (a JSON file) to read them.
if (MODULE_TIMING && process.env.WAVE_MODULE_IDS) {
  const out = process.env.WAVE_MODULE_IDS;
  const write = (ids) => require("node:fs").writeFileSync(out, JSON.stringify(ids));
  // Metro's own default when none is set: ids in the order paths are first asked.
  const incremental = () => {
    const known = new Map();
    return (modulePath) => {
      if (!known.has(modulePath)) known.set(modulePath, known.size);
      return known.get(modulePath);
    };
  };
  const createModuleIdFactory = config.serializer.createModuleIdFactory ?? incremental;
  config.serializer.createModuleIdFactory = () => {
    const idOf = createModuleIdFactory();
    const ids = {};
    let timer = null;
    process.on("exit", () => write(ids));
    return (modulePath) => {
      const id = idOf(modulePath);
      if (ids[id] === undefined) {
        ids[id] = path.relative(__dirname, modulePath).replaceAll("\\", "/");
        // Metro can crash on exit after writing the bundle: write as the ids settle too.
        clearTimeout(timer);
        timer = setTimeout(() => write(ids), 2000);
        timer.unref();
      }
      return id;
    };
  };
}

// Perf profiler builds (#1423): React's profiling renderer, so `<Profiler>`'s `onRender` runs in a
// release bundle (`src/lib/renderCost.tsx`). Never in a build that ships.
if (
  process.env.EXPO_PUBLIC_WAVE_PERF === "1" &&
  process.env.EXPO_PUBLIC_WAVE_PERF_PROFILER === "1"
) {
  const resolveRequest = config.resolver.resolveRequest;
  config.resolver.resolveRequest = (context, moduleName, platform) => {
    const name = moduleName.endsWith("/implementations/ReactFabric-prod")
      ? moduleName.replace(/-prod$/, "-profiling")
      : moduleName;
    return (resolveRequest ?? context.resolveRequest)(context, name, platform);
  };
}

const uniwind = withUniwindConfig(config, {
  cssEntryFile: "./global.css",
  dtsFile: "./uniwind-types.d.ts",
});

// The canvas keeps Metro's cache in its own worktree. uniwind's default, the system temp folder, is
// shared by every worktree, and has handed one worktree another's cached expo-router context, so
// it ran that one's screens.
if (process.env.WAVE_CANVAS === "1") {
  // The store uniwind extends, from the metro-cache it resolves.
  const fromUniwind = require("node:module").createRequire(require.resolve("uniwind/package.json"));
  const store = fromUniwind("metro-cache/private/stores/FileStore");
  const FileStore = store.default ?? store;
  class CanvasStore extends FileStore {
    // Like uniwind's store: the compiled CSS is never cached.
    async set(key, value) {
      if (value?.output?.[0]?.data?.css?.skipCache) return;
      return super.set(key, value);
    }
  }
  uniwind.cacheStores = [new CanvasStore({ root: path.join(__dirname, ".canvas-metro-cache") })];
}

// These substitutions run after uniwind installs its resolver; Android always takes its original path.
const uniwindResolve = uniwind.resolver.resolveRequest;
uniwind.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform !== "web") return uniwindResolve(context, moduleName, platform);
  const relative = path.relative(__dirname, context.originModulePath);
  const fromApp =
    relative.startsWith(`src${path.sep}`) &&
    !relative.startsWith(`${path.join("src", "canvas")}${path.sep}`);
  const stand = (file) => ({
    type: "sourceFile",
    filePath: path.join(__dirname, "src/canvas", file),
  });
  if (moduleName === "expo-sqlite/kv-store") return stand("kvStore.ts");
  if (moduleName === "@wave/client/artworkUri") return stand("artworkUri.ts");
  if (/\/exports\/(Text|TextInput|Switch)$/.test(moduleName)) {
    if (relative.startsWith(`${path.join("src", "canvas")}${path.sep}`))
      return context.resolveRequest(context, moduleName, platform);
    if (moduleName.endsWith("/Switch")) return stand("switchExport.tsx");
    return stand(moduleName.endsWith("/Text") ? "textExport.ts" : "textInputExport.ts");
  }
  if (
    moduleName === "./NativeSafeAreaProvider" &&
    context.originModulePath.includes("react-native-safe-area-context")
  )
    return stand("safeAreaProvider.tsx");
  if (fromApp && moduleName === "expo") return stand("expoShim.ts");
  if (fromApp && moduleName === "react-native-worklets") return stand("workletsShim.ts");
  // Explicit extensions otherwise skip Metro's platform siblings.
  if (moduleName.startsWith(".") && /\.tsx?$/.test(moduleName)) {
    const web = path.resolve(
      path.dirname(context.originModulePath),
      moduleName.replace(/\.(tsx?)$/, ".web.$1"),
    );
    if (require("node:fs").existsSync(web)) return { type: "sourceFile", filePath: web };
  }
  if (
    /(StyleSheet|^\.)\/preprocess$/.test(moduleName) &&
    context.originModulePath.includes("react-native-web")
  ) {
    return stand("rnwPreprocess.js");
  }
  // The wrapper reads react-native-web's index while that index is still loading.
  if (moduleName.endsWith("exports/InputAccessoryView"))
    return context.resolveRequest(context, moduleName, platform);
  return uniwindResolve(context, moduleName, platform);
};

module.exports = uniwind;
