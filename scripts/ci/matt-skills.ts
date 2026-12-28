// Vendors Matt Pocock's skills (github.com/mattpocock/skills, MIT) into .agents/skills so every
// account gets the same copy and agents can reach for them on their own: upstream marks a dozen
// of them `disable-model-invocation: true`, no setting lifts that, and a personal copy of a skill
// shadows the project's, so the repo carries its own without the flag (#1993).
// Reads the skill list from upstream's plugin manifest, so a skill upstream adds or drops follows.
//   node scripts/ci/matt-skills.ts   (pnpm mattpocock:update)
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const upstream = "https://github.com/mattpocock/skills";
const skillsDir = ".agents/skills";
const manifestPath = join(skillsDir, "mattpocock.json");

/** Upstream skills the repo keeps its own version of. */
export const KEPT_LOCAL = new Set(["implement", "implement-spec", "grill-me", "tdd"]);
/** Upstream names that would clash with a harness's own command, and the name they get. */
export const RENAMED: Readonly<Record<string, string>> = { "code-review": "matt-code-review" };

/** The SKILL.md as the repo keeps it: named `name`, without `disable-model-invocation`. */
export function vendoredSkill(skillMd: string, name: string): string {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(skillMd);
  if (!match) throw new Error(`SKILL.md for ${name} has no frontmatter`);
  const lines = match[1]!
    .split(/\r?\n/)
    .filter((line) => !/^disable-model-invocation\s*:/.test(line))
    .map((line) => (/^name\s*:/.test(line) ? `name: ${name}` : line));
  return `---\n${lines.join("\n")}\n---${skillMd.slice(match[0].length)}`;
}

/** The text with each mention of a renamed skill pointing at its name here. */
export function renamedMentions(text: string): string {
  return Object.entries(RENAMED).reduce(
    (out, [from, to]) => out.replace(new RegExp(`(?<![\\w-])${from}(?![\\w-])`, "g"), to),
    text,
  );
}

/** Each skill the plugin ships, as [its folder in upstream, its name here]. */
export function vendoredNames(pluginJson: string): [string, string][] {
  const { skills } = JSON.parse(pluginJson) as { skills: string[] };
  return skills
    .map((path): [string, string] => [path, basename(path)])
    .filter(([, name]) => !KEPT_LOCAL.has(name))
    .map(([path, name]) => [path, RENAMED[name] ?? name]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const checkout = mkdtempSync(join(tmpdir(), "mattpocock-skills-"));
  try {
    execFileSync("git", ["clone", "--quiet", "--depth", "1", upstream, checkout], {
      stdio: "ignore",
      windowsHide: true,
    });
    const commit = execFileSync("git", ["-C", checkout, "rev-parse", "HEAD"], {
      encoding: "utf8",
      windowsHide: true,
    }).trim();
    const skills = vendoredNames(
      readFileSync(join(checkout, ".claude-plugin", "plugin.json"), "utf8"),
    );

    const previous: string[] = existsSync(manifestPath)
      ? (JSON.parse(readFileSync(manifestPath, "utf8")) as { skills: string[] }).skills
      : [];
    for (const name of previous) rmSync(join(skillsDir, name), { recursive: true, force: true });

    for (const [path, name] of skills) {
      const target = join(skillsDir, name);
      rmSync(target, { recursive: true, force: true });
      cpSync(join(checkout, path), target, { recursive: true });
      for (const file of readdirSync(target, { recursive: true, encoding: "utf8" })) {
        if (!file.endsWith(".md")) continue;
        const text = renamedMentions(readFileSync(join(target, file), "utf8"));
        writeFileSync(join(target, file), file === "SKILL.md" ? vendoredSkill(text, name) : text);
      }
    }

    const names = skills.map(([, name]) => name);
    writeFileSync(
      manifestPath,
      `${JSON.stringify({ source: upstream, commit, skills: names }, null, 2)}\n`,
    );
    console.log(`Vendored ${names.length} skills from ${upstream} at ${commit.slice(0, 7)}.`);
  } finally {
    rmSync(checkout, { recursive: true, force: true });
  }
}
