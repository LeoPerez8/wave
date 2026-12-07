#!/usr/bin/env bash
# Lanes: permanent worktrees, each with its own real install, so none borrows node_modules.
#   scripts/lane.sh take <branch> [<base>]  take the first free lane, switch it to <branch>
#                                           (made from <base>, default origin/main), print its path
#   scripts/lane.sh release <lane>          reset a lane (number, name or path) and free it,
#                                           keeping node_modules
#   scripts/lane.sh sync <lane>             install in a lane (offline, frozen) only when its
#                                           lockfile changed since its last install
#   scripts/lane.sh list                    each lane with its branch and owner, or free
#   scripts/lane.sh main                    put the main checkout on the newest origin/main
# WAVE_LANE_ROOT (default C:/w) and WAVE_LANES (default 8) say where the lanes live and how many;
# WAVE_LANE_OWNER names who takes one (default: the time it was taken).
set -euo pipefail

lane_root="${WAVE_LANE_ROOT:-C:/w}"
lane_count="${WAVE_LANES:-8}"
printf -v taken_at '%(%F %H:%M)T' -1
owner="${WAVE_LANE_OWNER:-taken $taken_at}"

die() {
  echo "lane.sh: $*" >&2
  exit 1
}

lane_path() { echo "$lane_root/lane-$1"; }

# A checkout's own git dir, read without running git: the main checkout's .git folder, or the
# folder a worktree's .git file names.
git_dir() {
  local line
  if [ -d "$1/.git" ]; then
    echo "$1/.git"
    return
  fi
  read -r line <"$1/.git"
  line="${line#gitdir: }"
  case "$line" in
    /* | [A-Za-z]:*) echo "$line" ;;
    *) echo "$1/$line" ;;
  esac
}

# The lane's own git dir holds its owner and its lockfile stamp, out of the tree.
owner_file() { echo "$(git_dir "$1")/wave-lane-owner"; }
stamp_file() { echo "$(git_dir "$1")/wave-lane-lockfile"; }

# Free: not made yet, or a worktree with no owner. Any other folder there is left alone.
lane_is_free() { [ ! -e "$1" ] || { [ -e "$1/.git" ] && [ ! -e "$(owner_file "$1")" ]; }; }

# Writes the owner file only if there is none, so two takers never get the same lane.
claim() { (set -o noclobber && echo "$owner" >"$(owner_file "$1")") 2>/dev/null; }

# Claims the first free lane, making it on first use, and prints its path.
claim_free_lane() {
  local n lane
  for ((n = 1; n <= lane_count; n++)); do
    lane="$(lane_path "$n")"
    lane_is_free "$lane" || continue
    [ -e "$lane" ] || git worktree add -q --detach "$lane" "$1" || continue
    if claim "$lane"; then
      echo "$lane"
      return
    fi
  done
  return 1
}

lockfile_hash() { git -C "$1" hash-object pnpm-lock.yaml 2>/dev/null || true; }

lockfile_changed() { [ "$(lockfile_hash "$1")" != "$(cat "$(stamp_file "$1")" 2>/dev/null)" ]; }

# Installs when the lockfile differs from the one stamped at the checkout's last install, with
# the given flags; a checkout's first install is a full one, since the store may lack packages.
# pnpm's output goes to stderr, so stdout carries only what the command answers.
install_if_changed() {
  local dir="$1"
  shift
  lockfile_changed "$dir" || return 0
  [ -e "$(stamp_file "$dir")" ] || set --
  # Offline fails when the store lacks a package the new lockfile names; then fetch it.
  (cd "$dir" && pnpm install --frozen-lockfile "$@") >&2 ||
    (cd "$dir" && pnpm install --frozen-lockfile) >&2
  lockfile_hash "$dir" >"$(stamp_file "$dir")"
}

# A local branch, or one on origin that switch makes a local copy of.
branch_exists() {
  git show-ref -q --verify "refs/heads/$1" || git show-ref -q --verify "refs/remotes/origin/$1"
}

# The worktree, lane or not, that has the branch checked out; nothing when none has.
checked_out_in() {
  git worktree list --porcelain |
    awk -v ref="branch refs/heads/$1" '/^worktree /{path=substr($0, 10)} $0==ref{print path}'
}

# A take that fails after its claim detaches the lane and frees it again.
taken=""
unclaim_on_failure() {
  [ "$?" -ne 0 ] && [ -n "$taken" ] || return 0
  git -C "$taken" switch -q --detach 2>/dev/null || true
  rm -f "$(owner_file "$taken")"
}

take() {
  local branch="$1" base="${2:-origin/main}" holder
  holder="$(checked_out_in "$branch")"
  [ -z "$holder" ] || die "$branch is already checked out in $holder."
  git fetch -q origin
  git rev-parse -q --verify "$base^{commit}" >/dev/null || die "$base is not a commit."
  trap unclaim_on_failure EXIT
  taken="$(claim_free_lane "$base")" || die "all $lane_count lanes are taken; release one first."
  if branch_exists "$branch"; then
    git -C "$taken" switch -q "$branch"
  else
    git -C "$taken" switch -q --no-track -c "$branch" "$base"
  fi
  install_if_changed "$taken" --offline
  echo "$taken"
}

# A lane named by its number, its name or its path; nothing else, since release discards work.
lane_named() {
  local n="${1##*lane-}"
  [[ "$n" =~ ^[0-9]+$ ]] && [ "$n" -ge 1 ] && [ "$n" -le "$lane_count" ] && [ -e "$(lane_path "$n")" ] ||
    die "$1 is not a lane under $lane_root."
  lane_path "$n"
}

release() {
  local lane
  lane="$(lane_named "$1")"
  git -C "$lane" reset -q --hard
  git -C "$lane" clean -q -fdx -e node_modules
  git -C "$lane" switch -q --detach
  rm -f "$(owner_file "$lane")"
}

list() {
  local n lane
  for ((n = 1; n <= lane_count; n++)); do
    lane="$(lane_path "$n")"
    if lane_is_free "$lane"; then
      echo "lane-$n  free"
    else
      echo "lane-$n  $(git -C "$lane" branch --show-current)  $(cat "$(owner_file "$lane")")"
    fi
  done
}

# The main checkout follows main; nobody edits in it, so its uncommitted changes are discarded.
# Untracked files stay, since .worktrees and node_modules live there.
main_checkout() {
  local main
  main="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"
  git -C "$main" fetch -q origin
  git -C "$main" switch -q --discard-changes -C main origin/main 2>/dev/null ||
    git -C "$main" switch -q --discard-changes --detach origin/main
  install_if_changed "$main"
}

case "${1:-}" in
  take) [ "$#" -ge 2 ] || die "usage: lane.sh take <branch> [<base>]"; take "$2" "${3:-}" ;;
  release) [ "$#" -eq 2 ] || die "usage: lane.sh release <lane>"; release "$2" ;;
  sync)
    [ "$#" -eq 2 ] || die "usage: lane.sh sync <lane>"
    install_if_changed "$(lane_named "$2")" --offline
    ;;
  list) list ;;
  main) main_checkout ;;
  *) sed -n 3,12p "$0" >&2; exit 64 ;;
esac
