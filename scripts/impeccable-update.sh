#!/usr/bin/env bash
# Refreshes the vendored impeccable skill (github.com/pbakaus/impeccable) for every harness:
#   - the skill itself goes to .agents/skills/impeccable (Codex and Gemini read .agents/skills;
#     Claude Code reads it through the .claude/skills symlink);
#   - Claude Code's impeccable subagents go to .claude/agents, pointed at that same skill.
# Codex and Gemini have no subagent files: the skill falls back to reference/degraded/ there.
#   bash scripts/impeccable-update.sh   (pnpm impeccable:update)
set -euo pipefail

root="$(git rev-parse --show-toplevel)"
cd "$root"

pnpm dlx impeccable@latest install -y --providers=codex --scope=project --no-hooks --force

scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
git -C "$scratch" init -q
(cd "$scratch" && pnpm dlx impeccable@latest install -y --providers=claude --scope=project --no-hooks)

rm -f .claude/agents/impeccable-*.md
mkdir -p .claude/agents
for agent in "$scratch"/.claude/agents/impeccable-*.md; do
  sed -e 's#\.\./skills/impeccable/#../../.agents/skills/impeccable/#g' \
    -e 's#\.claude/skills/impeccable/#.agents/skills/impeccable/#g' \
    "$agent" >".claude/agents/$(basename "$agent")"
done
echo "impeccable refreshed: $(cat .agents/skills/impeccable/scripts/VERSION 2>/dev/null || echo unknown)"
