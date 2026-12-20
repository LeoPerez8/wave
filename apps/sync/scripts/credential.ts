/**
 * A sync database credential for the owner's scripts: the shell's environment variable [name],
 * else Windows' Credential Manager through the owner's helper (`~/.wave/credential.ps1`, or
 * WAVE_CREDENTIAL_SCRIPT) under `wave-sync/<target>`, never from a command line.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** A sync database credential: the shell's, else the owner's Credential Manager helper's. */
export const credential = (name: string, target = name): string | undefined => {
  const value = process.env[name];
  if (value !== undefined && value !== "") return value;
  const helper = process.env.WAVE_CREDENTIAL_SCRIPT ?? join(homedir(), ".wave", "credential.ps1");
  if (!existsSync(helper)) return undefined;
  try {
    const stored = execFileSync(
      "powershell",
      ["-NoProfile", "-NonInteractive", "-File", helper, "get", `wave-sync/${target}`],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true },
    ).trim();
    return stored === "" ? undefined : stored;
  } catch {
    return undefined;
  }
};

/** Local SQLite databases need neither a Turso token nor a credential helper. */
export const databaseConfig = (url: string, lookup = credential) => {
  if (/^file:/i.test(url) || url === ":memory:") return { url };
  const authToken = lookup("TURSO_AUTH_TOKEN", "TURSO_DB_TOKEN");
  return authToken === undefined ? { url } : { url, authToken };
};
