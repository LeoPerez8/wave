interface SourceMap {
  readonly sources?: readonly string[];
  readonly sections?: readonly { readonly map: SourceMap }[];
}

/** Metro emits both flat and indexed (nested sections) version 3 source maps. */
export const androidModules = (map: SourceMap): string[] => [
  ...(map.sources ?? []),
  ...(map.sections ?? []).flatMap((section) => androidModules(section.map)),
];

/** Reject web stand-ins in Metro's actual Android source-map module list. */
export function assertAndroidModules(modules: readonly string[]): void {
  const leaked = modules.filter((file) => {
    const path = file.replaceAll("\\", "/");
    return /(?:^|\/)src\/canvas\//.test(path) || /\.web\.tsx?$/.test(path);
  });
  if (leaked.length > 0)
    throw new Error(`Android bundle reaches web stand-ins:\n${leaked.join("\n")}`);
}
