// The canvas snapshot's decisions (docs/canvas.md › The snapshot): which database to copy and
// what snapshot.json says. The copying itself is in snapshot.ts.
import { posix, win32 } from "node:path";

export type SourceInput = {
  readonly platform: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly home: string;
  /** The script's arguments, after the script's own path. */
  readonly args: readonly string[];
};

/** The `--from <path>` (or `--from=<path>`) argument, when given. */
const fromArgument = (args: readonly string[]): string | undefined => {
  let from: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg.startsWith("--from=")) from = arg.slice("--from=".length);
    else if (arg === "--from") from = args[++i];
    else throw new Error(`Unknown argument: ${arg}`);
    if (from === undefined || from === "") throw new Error("--from needs a path");
  }
  return from;
};

/**
 * The database to copy: `--from`, else the desktop app's wave.db. The desktop app keeps it in
 * Electron's userData folder for the product name "Wave" (apps/desktop/src/main/index.ts), which
 * WAVE_DATA_DIR replaces.
 */
export const snapshotSource = ({ platform, env, home, args }: SourceInput): string => {
  const from = fromArgument(args);
  if (from !== undefined) return from;
  const path = platform === "win32" ? win32 : posix;
  const dataDir = env["WAVE_DATA_DIR"];
  if (dataDir !== undefined && dataDir !== "") return path.join(dataDir, "wave.db");
  const appData =
    platform === "win32"
      ? (env["APPDATA"] ?? path.join(home, "AppData", "Roaming"))
      : platform === "darwin"
        ? path.join(home, "Library", "Application Support")
        : (env["XDG_CONFIG_HOME"] ?? path.join(home, ".config"));
  return path.join(appData, "Wave", "wave.db");
};

/** snapshot.json: when the copy was made and from where; the gallery shows its age. */
export const snapshotInfo = ({ copiedAt, source }: { copiedAt: Date; source: string }): string =>
  `${JSON.stringify({ copiedAt: copiedAt.toISOString(), source }, null, 2)}\n`;
