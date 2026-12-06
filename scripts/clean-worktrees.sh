#!/usr/bin/env bash
# Lists the worktrees that can go: merged into origin/main, nothing uncommitted, idle, and no
# other worktree's node_modules linked into theirs. Pass --apply to remove them. It never
# removes anything else; it prints those to decide on.
#   scripts/clean-worktrees.sh [--apply]
set -uo pipefail

idle_minutes=120
apply=false
[ "${1:-}" = "--apply" ] && apply=true

# Reading status must not refresh a worktree's index: that write would make every worktree
# look used a moment ago.
export GIT_OPTIONAL_LOCKS=0

git fetch -q origin main
main_checkout="$(git worktree list --porcelain | sed -n '1s/^worktree //p')"

unix_path() { cygpath -u "$1" 2>/dev/null || printf '%s\n' "$1"; }

in_use() {
  local dir
  for dir in /proc/[0-9]*/cwd; do
    case "$(readlink "$dir" 2>/dev/null)/" in "$1"/*) return 0 ;; esac
  done
  return 1
}

# A worktree can borrow another's install: its node_modules entries are links into the donor's
# (Windows junctions from link-modules). Removing a donor breaks every borrower, so donors stay.
donors="$(mktemp)"
git worktree list --porcelain | sed -n 's/^worktree //p' | while read -r path; do
  pnpm_dir="$(unix_path "$path")/node_modules/.pnpm"
  [ -L "$pnpm_dir" ] || continue
  target="$(readlink "$pnpm_dir")"
  printf '%s\n' "$(unix_path "${target%/node_modules/.pnpm}")"
done | sort -u > "$donors"

# Deletes a worktree's folder without following links: on Windows `rd /s /q` removes a junction
# itself and never what it points at (robocopy /MIR and some recursive deletes go through it and
# empty the donor). `git worktree prune` at the end unregisters it.
remove_tree() {
  if command -v cmd >/dev/null 2>&1; then
    # Separate arguments: Git Bash mangles quotes embedded in one cmd string.
    cmd //c rd //s //q "$(cygpath -w "$1")" 2>/dev/null
  else
    rm -rf "$1" # rm doesn't follow symlinks
  fi
  [ -e "$1" ] && { echo "could not remove $1" >&2; return 1; }
  echo "removed $1"
}
export -f remove_tree

# Deleting a big node_modules takes minutes on Windows, so several go at once.
jobs="${CLEAN_WORKTREES_JOBS:-6}"
removable="$(mktemp)"
trap 'rm -f "$donors" "$removable"' EXIT

git worktree prune
git worktree list --porcelain | sed -n 's/^worktree //p' | while read -r path; do
  [ "$path" = "$main_checkout" ] && continue
  reason=""
  if ! git merge-base --is-ancestor "$(git -C "$path" rev-parse HEAD)" origin/main; then
    reason="not merged"
  elif [ -n "$(find "$(git -C "$path" rev-parse --git-dir)" -mindepth 1 -maxdepth 1 -mmin "-$idle_minutes" ! -name index -print -quit)" ]; then
    reason="used in the last $idle_minutes min"
  elif [ -n "$(git -C "$path" status --porcelain)" ]; then
    reason="uncommitted changes"
  elif grep -qxF "$(unix_path "$path")" "$donors"; then
    reason="another worktree's node_modules links into it"
  elif in_use "$path"; then
    reason="a process runs inside it"
  fi
  if [ -n "$reason" ]; then
    echo "keep   $path ($reason)"
  elif $apply; then
    printf '%s\n' "$path" >> "$removable"
  else
    echo "remove $path"
  fi
done
if $apply && [ -s "$removable" ]; then
  tr '\n' '\0' < "$removable" | xargs -0 -P "$jobs" -I{} bash -c 'remove_tree "$1"' _ {}
  git worktree prune
fi
