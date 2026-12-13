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
# Lanes 1 to 8 are always there to take. With all 8 taken, take opens lane 9 and up, to 12 at
# most, only while the machine has room for another (room_problems): free memory, committed
# memory, CPU load and free disk, read at that moment. A refusal names each reading out of range.
# WAVE_LANE_ROOT (default C:/w) says where the lanes live, and WAVE_LANE_OWNER who takes one
# (default: the time it was taken). For tests only: WAVE_LANES and WAVE_LANE_CEILING can lower the
# 8 and the 12, never raise them, and WAVE_LANE_READINGS stands in for the machine's readings.
set -euo pipefail

lane_root="${WAVE_LANE_ROOT:-C:/w}"
# The lanes always there, and the most there can be. The environment can only lower them.
base_lanes=8
ceiling=12
[[ "${WAVE_LANES:-}" =~ ^[1-9][0-9]*$ ]] && [ "$WAVE_LANES" -lt "$base_lanes" ] && base_lanes="$WAVE_LANES"
[[ "${WAVE_LANE_CEILING:-}" =~ ^[1-9][0-9]*$ ]] && [ "$WAVE_LANE_CEILING" -lt "$ceiling" ] &&
  ceiling="$WAVE_LANE_CEILING"
[ "$ceiling" -ge "$base_lanes" ] || ceiling="$base_lanes"

# What a lane past the base needs from the machine when it opens.
min_free_mb=8192    # free physical memory
max_commit_pct=80   # committed memory, as a share of the commit limit
max_cpu_pct=70      # CPU load, averaged over about 5 seconds
min_disk_gb=30      # free space on the lane root's drive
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

# The machine's readings, as "<free memory MB> <committed %> <CPU %> <free disk GB>": Windows'
# own counters through PowerShell, else Linux's /proc and df.
readings() {
  if [ -n "${WAVE_LANE_READINGS:-}" ]; then
    echo "$WAVE_LANE_READINGS"
  elif command -v powershell.exe >/dev/null; then
    WAVE_LANE_DRIVE="${lane_root:0:1}" powershell.exe -NoProfile -NonInteractive -Command '
      $os = Get-CimInstance Win32_OperatingSystem
      $cpu = 1..5 | ForEach-Object {
        (Get-CimInstance Win32_Processor | Measure-Object LoadPercentage -Average).Average
        Start-Sleep -Milliseconds 1000
      } | Measure-Object -Average
      $disk = (Get-PSDrive $env:WAVE_LANE_DRIVE).Free
      $commit = 100 * ($os.TotalVirtualMemorySize - $os.FreeVirtualMemory) / $os.TotalVirtualMemorySize
      "{0} {1} {2} {3}" -f [math]::Floor($os.FreePhysicalMemory / 1KB), [math]::Ceiling($commit),
        [math]::Ceiling($cpu.Average), [math]::Floor($disk / 1GB)' | tr -d '\r'
  else
    local idle1 total1 idle2 total2 spent disk_dir="$lane_root"
    cpu_times() { awk '/^cpu / {print $5 + $6, $2 + $3 + $4 + $5 + $6 + $7 + $8}' /proc/stat; }
    read -r idle1 total1 < <(cpu_times)
    sleep 5
    read -r idle2 total2 < <(cpu_times)
    spent=$((total2 - total1 > 0 ? total2 - total1 : 1))
    [ -e "$disk_dir" ] || disk_dir=.
    awk -v cpu="$(((100 * (spent - idle2 + idle1) + spent - 1) / spent))" \
      -v disk="$(df -Pk "$disk_dir" | awk 'NR == 2 {print int($4 / 1048576)}')" '
      /^MemAvailable:/ {free = $2} /^Committed_AS:/ {used = $2} /^CommitLimit:/ {limit = $2}
      END {printf "%d %d %d %d\n", free / 1024, int((100 * used + limit - 1) / limit), cpu, disk}
    ' /proc/meminfo
  fi
}

# Each reading out of range for another lane, one per line; nothing when there's room.
room_problems() {
  local free commit cpu disk
  read -r free commit cpu disk < <(readings)
  [[ "$free $commit $cpu $disk" =~ ^[0-9]+\ [0-9]+\ [0-9]+\ [0-9]+$ ]] ||
    { echo "couldn't read the machine (got \"$free $commit $cpu $disk\")"; return; }
  [ "$free" -ge "$min_free_mb" ] ||
    echo "free memory $(awk -v m="$free" 'BEGIN {printf "%.1f", m / 1024}') GB < $((min_free_mb / 1024)) GB"
  [ "$commit" -le "$max_commit_pct" ] || echo "committed memory $commit% > $max_commit_pct%"
  [ "$cpu" -le "$max_cpu_pct" ] || echo "CPU $cpu% > $max_cpu_pct%"
  [ "$disk" -ge "$min_disk_gb" ] || echo "free disk $disk GB < $min_disk_gb GB"
}

# Claims [lane], making it on first use from [base], and prints its path.
claim_lane() {
  [ -e "$1" ] || git worktree add -q --detach "$1" "$2" || return 1
  claim "$1" && echo "$1"
}

# Claims the first free lane of the base; past it, while the machine has room, a free lane
# already made, else a new one. Prints its path, or why there is none on stderr.
claim_free_lane() {
  local n lane problems
  for ((n = 1; n <= base_lanes; n++)); do
    lane="$(lane_path "$n")"
    lane_is_free "$lane" && claim_lane "$lane" "$1" && return
  done
  for ((n = base_lanes + 1; n <= ceiling; n++)); do
    lane_is_free "$(lane_path "$n")" && break
  done
  if [ "$n" -gt "$ceiling" ]; then
    echo "lane.sh: all $ceiling lanes are taken; release one first." >&2
    return 1
  fi
  problems="$(room_problems)"
  if [ -n "$problems" ]; then
    echo "lane.sh: all $base_lanes lanes are taken and the machine has no room for another: ${problems//$'\n'/; }. Release one first." >&2
    return 1
  fi
  # Lanes already made come before new ones.
  for ((n = base_lanes + 1; n <= ceiling; n++)); do
    lane="$(lane_path "$n")"
    [ -e "$lane" ] && lane_is_free "$lane" && claim_lane "$lane" "$1" && return
  done
  for ((n = base_lanes + 1; n <= ceiling; n++)); do
    lane="$(lane_path "$n")"
    [ -e "$lane" ] || { claim_lane "$lane" "$1" && return; }
  done
  echo "lane.sh: all $ceiling lanes are taken; release one first." >&2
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
  taken="$(claim_free_lane "$base")" || exit 1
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
  [[ "$n" =~ ^[0-9]+$ ]] && [ "$n" -ge 1 ] && [ "$n" -le "$ceiling" ] && [ -e "$(lane_path "$n")" ] ||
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
  for ((n = 1; n <= ceiling; n++)); do
    lane="$(lane_path "$n")"
    # Past the base, only the lanes made so far.
    [ "$n" -le "$base_lanes" ] || [ -e "$lane" ] || continue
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
  *) sed -n 3,16p "$0" >&2; exit 64 ;;
esac
