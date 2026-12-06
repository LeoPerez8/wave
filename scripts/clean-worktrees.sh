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
trap 'rm -f "$donors"' EXIT
git worktree list --porcelain | sed -n 's/^worktree //p' | while read -r path; do
  pnpm_dir="$(unix_path "$path")/node_modules/.pnpm"
  [ -L "$pnpm_dir" ] || continue
  target="$(readlink "$pnpm_dir")"
  printf '%s\n' "$(unix_path "${target%/node_modules/.pnpm}")"
done | sort -u > "$donors"

# Drops the links in a worktree's node_modules dirs without following them, so removing the
# worktree can't reach into a donor's files.
drop_links() {
  local dir
  for dir in "$1/node_modules" "$1"/apps/*/node_modules "$1"/packages/*/node_modules; do
    [ -d "$dir" ] || continue
    if command -v powershell.exe >/dev/null 2>&1; then
      # Windows: walk the real dirs and delete each junction itself, never what it points at.
      powershell.exe -NoProfile -Command "
        \$stack = New-Object System.Collections.Stack; \$stack.Push('$(cygpath -w "$dir")')
        while (\$stack.Count) { \$p = \$stack.Pop()
          foreach (\$e in [System.IO.Directory]::EnumerateFileSystemEntries(\$p)) {
            \$a = [System.IO.File]::GetAttributes(\$e)
            if (\$a -band [System.IO.FileAttributes]::ReparsePoint) { [System.IO.Directory]::Delete(\$e, \$false) }
            elseif (\$a -band [System.IO.FileAttributes]::Directory) { \$stack.Push(\$e) } } }" >/dev/null
    else
      find "$dir" -type l -delete
    fi
  done
}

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
    # Only a borrower's links lead outside it; a real install's stay inside the worktree.
    [ -L "$(unix_path "$path")/node_modules/.pnpm" ] && drop_links "$(unix_path "$path")"
    git worktree remove --force "$path" && echo "removed $path"
  else
    echo "remove $path"
  fi
done
