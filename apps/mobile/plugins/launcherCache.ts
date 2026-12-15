import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Inputs to the generated portion only. Expo still merges the current app's
// manifest, splash base style, version and other resources on every build.
const inputs = [
  ".node-version",
  ...[
    "inkPalette",
    "launcherIcon",
    "logo",
    "launchLogo",
    "launchTheme",
    "motion",
    "themeChoice",
    "theme",
    "palette",
    "colour",
  ].map((name) => `packages/core/src/${name}.ts`),
  "apps/mobile/src/settings/launcherAlias.ts",
  ...[
    "launcherCache",
    "launcherIcons",
    "launchLogoDrawable",
    "launchSplashResources",
    "withLaunchSplash",
    "withLauncherIcons",
  ].map((name) => `apps/mobile/plugins/${name}.ts`),
];

export const launcherCacheKey = (read = (path: string) => readFileSync(path, "utf8")): string => {
  const hash = createHash("sha256");
  for (const path of inputs) hash.update(JSON.stringify([path, read(path)]));
  return "mobile-launcher-" + hash.digest("hex");
};

/** CI restores one exact key. Local prebuild and tests need no cache. */
export const cachedLauncherResource = <T>(
  name: string,
  generate: () => T,
  directory = process.env.WAVE_LAUNCHER_CACHE,
): T => {
  if (!directory) return generate();
  const path = join(directory, name + ".json");
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch (error) {
    if (!(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code !== "ENOENT")
      throw error;
  }
  const value = generate();
  mkdirSync(directory, { recursive: true });
  const temp = path + "." + process.pid;
  writeFileSync(temp, JSON.stringify(value));
  renameSync(temp, path);
  return value;
};
