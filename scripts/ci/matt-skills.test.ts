import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renamedMentions, vendoredNames, vendoredSkill } from "./matt-skills.ts";

describe("vendoredSkill", () => {
  it("drops disable-model-invocation and keeps the rest of the skill as it was", () => {
    const skill = [
      "---",
      "name: to-spec",
      'description: "Turn the conversation into a spec."',
      "disable-model-invocation: true",
      "---",
      "",
      "Body with disable-model-invocation: true quoted.",
    ].join("\n");
    assert.equal(
      vendoredSkill(skill, "to-spec"),
      [
        "---",
        "name: to-spec",
        'description: "Turn the conversation into a spec."',
        "---",
        "",
        "Body with disable-model-invocation: true quoted.",
      ].join("\n"),
    );
  });

  it("names the skill after the folder it lands in", () => {
    const skill = "---\r\nname: code-review\r\ndescription: Review.\r\n---\r\nBody\r\n";
    assert.equal(
      vendoredSkill(skill, "matt-code-review"),
      "---\nname: matt-code-review\ndescription: Review.\n---\r\nBody\r\n",
    );
  });

  it("refuses a SKILL.md without frontmatter", () => {
    assert.throws(() => vendoredSkill("# No frontmatter", "tdd"));
  });
});

describe("renamedMentions", () => {
  it("points every mention of a renamed skill at its name here, and nothing else", () => {
    assert.equal(
      renamedMentions(
        'Run `/code-review`, or call the Skill tool with "code-review"; code-reviewer stays.',
      ),
      'Run `/matt-code-review`, or call the Skill tool with "matt-code-review"; code-reviewer stays.',
    );
  });
});

describe("vendoredNames", () => {
  it("skips the skills the repo keeps its own of and renames those that clash", () => {
    const plugin = JSON.stringify({
      skills: [
        "./skills/engineering/tdd",
        "./skills/engineering/implement",
        "./skills/engineering/implement-spec",
        "./skills/engineering/code-review",
      ],
    });
    assert.deepEqual(vendoredNames(plugin), [
      ["./skills/engineering/tdd", "tdd"],
      ["./skills/engineering/code-review", "matt-code-review"],
    ]);
  });
});
