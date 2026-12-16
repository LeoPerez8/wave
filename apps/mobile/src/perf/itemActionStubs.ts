import { readFileSync } from "node:fs";
import { stubModule } from "./renderHarness.ts";

// Every module itemActions imports is a stub of no-ops, except Core, React, Effect and the
// pieces under test; the names come from its own import lines so the stubs follow the file.
export function itemActionStubs(overrides: Record<string, string> = {}) {
  const source = readFileSync(new URL("../playback/itemActions.ts", import.meta.url), "utf8");
  const real = new Set(["@wave/core", "react", "effect/Effect", "./goToArtistPress"]);
  const stubs: Record<string, string> = {};
  for (const [, names, from] of source.matchAll(
    /^import\s+(?!type\s)\{([^}]*)\}\s+from\s+"([^"]+)";/gms,
  )) {
    if (real.has(from!)) continue;
    const exported = names!
      .split(",")
      .map((name) => name.trim())
      .filter((name) => name !== "" && !name.startsWith("type "));
    stubs[from!] = stubModule(
      exported.map((name) => `export const ${name} = ${overrides[name] ?? "() => {}"};`).join("\n"),
    );
  }
  stubs["expo-haptics"] = stubModule(
    `export const impactAsync = () => {}; export const ImpactFeedbackStyle = {};`,
  );
  return stubs;
}
