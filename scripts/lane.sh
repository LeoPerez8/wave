#!/usr/bin/env bash
# Lanes: permanent worktrees, each with its own real install, so none borrows node_modules.
#   scripts/lane.sh take <branch> [<base>]  take the first free lane, switch it to <branch>
#                                           (made from <base>, default origin/main), print its path
#   scripts/lane.sh release <lane> [<branch>] [--force]
#                                           reset a lane (number, name or path) and free it,
#                                           keeping node_modules. It refuses a lane on a branch
#                                           other than <branch>, or held by another session that
#                                           is still active, and one with changed files or
#                                           commits on no remote unless --force
#   scripts/lane.sh sync <lane>             install in a lane (offline, frozen) only when its
#                                           lockfile changed since its last install
#   scripts/lane.sh list                    each lane with its branch, state and owner, or free
#   scripts/lane.sh main                    put the main checkout on the newest origin/main
# Lanes 1 to 8 are always there to take. With all 8 taken, take opens lane 9 and up, to 20 at
# most, only while the machine has room for another (room_problems): free memory, committed
# memory, CPU load and free disk, read at that moment. A refusal names each reading out of range.
# A taken lane is active, parked or empty. take records its holder: the agent session's process
# (the first ancestor of the calling shell that isn't a shell), with its start time so a reused
# PID doesn't count, the T3 Code thread when there is one, and the branch taken. Active: the
# holder is alive, or its thread is still open (one that can't be asked about counts as open),
# and the branch hasn't merged. Merged: the lane is still on the branch taken, and a merge commit
# brought that branch's own commits to origin/main. A lane on a detached HEAD or another branch,
# or whose branch only caught up with main, isn't merged. Parked: the lane holds work (changed
# files, or commits on no remote; when git can't answer, it counts as work). Empty: no work, and
# the holder is gone or the branch merged. With no lane free, take reuses an empty one before it opens one past the
# base; it never touches an active or parked lane, nor a free lane that holds work. A lane taken
# before holders were recorded counts as empty only once git hasn't written to it for 24 hours.
# take on a branch already in a lane nobody holds any more gives that lane back as it is.
# WAVE_LANE_ROOT (default C:/w) says where the lanes live, and WAVE_LANE_OWNER who takes one
# (default: the time it was taken). For tests only: WAVE_LANES and WAVE_LANE_CEILING can lower the
# 8 and the 20, never raise them, WAVE_LANE_READINGS stands in for the machine's readings, and
# WAVE_LANE_PROCESSES and WAVE_LANE_SELF for the process table and the calling process
# (T3CODE_CLI_PATH, set by T3 Code, is the CLI that answers whether a thread is open).
set -euo pipefail

lane_root="${WAVE_LANE_ROOT:-C:/w}"
# The lanes always there, and the most there can be. The environment can only lower them.
base_lanes=8
ceiling=20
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
# "<pid> <start> <base commit> <T3 thread>": the holder take recorded, and where the lane began.
# The branch taken is on a second line, which older copies of this script in other lanes ignore.
holder_file() { echo "$(git_dir "$1")/wave-lane-holder"; }
stamp_file() { echo "$(git_dir "$1")/wave-lane-lockfile"; }

# Free: not made yet, or a worktree with no owner. Any other folder there is left alone.
lane_is_free() { [ ! -e "$1" ] || { [ -e "$1/.git" ] && [ ! -e "$(owner_file "$1")" ]; }; }

# One take or release at a time chooses, resets and records lanes: an flock on file descriptor 9,
# which the system drops when the script ends, killed or not. Through perl, since Git Bash has no
# flock command. A process table read before the wait would miss a holder recorded during it, so
# load_processes comes after.
lock_lanes() {
  mkdir -p "$lane_root"
  exec 9>>"$lane_root/.lanes.lock"
  perl -MFcntl=:flock -e '
    open(my $lock, ">>&=", 9) or die "lane.sh: $!\n";
    exit if flock($lock, LOCK_EX | LOCK_NB);
    print STDERR "lane.sh: waiting for another take or release to finish.\n";
    flock($lock, LOCK_EX) or die "lane.sh: $!\n"'
}
unlock_lanes() { exec 9>&-; }

# Writes the owner file only if there is none. Under the lock, a take writes it last, so one
# killed before that leaves the lane free.
claim() { (set -o noclobber && echo "$owner" >"$(owner_file "$1")") 2>/dev/null; }

# The process table, one "<pid> <parent pid> <start> <name>" per line, read once per run.
process_table=""
load_processes() {
  [ -z "$process_table" ] || return 0
  if [ -n "${WAVE_LANE_PROCESSES+set}" ]; then
    process_table="$WAVE_LANE_PROCESSES"
  elif command -v powershell.exe >/dev/null; then
    process_table="$(powershell.exe -NoProfile -NonInteractive -Command '
      Get-CimInstance Win32_Process | ForEach-Object {
        "{0} {1} {2} {3}" -f $_.ProcessId, $_.ParentProcessId, $_.CreationDate.Ticks, $_.Name }' |
      tr -d '\r')"
  else
    local stat line name
    process_table="$(for stat in /proc/[0-9]*/stat; do
      line="$(cat "$stat" 2>/dev/null)" || continue
      name="${line#*(}" name="${name%)*}"
      # shellcheck disable=SC2086 # the fields after the name, split on purpose
      set -- ${line##*) }
      echo "${stat//[^0-9]/} $2 ${20} ${name// /_}"
    done)"
  fi
  process_table+=$'\n'
}

# Where the walk to the holder starts. Git Bash: the Windows PID of the outermost Git Bash
# process above this script, since the Windows processes between MSYS ones may be gone already.
# Elsewhere: this shell.
self_pid() {
  local pid="$$" parent
  if [ -n "${WAVE_LANE_SELF:-}" ]; then
    echo "$WAVE_LANE_SELF"
  elif [ -r "/proc/$$/winpid" ]; then
    while parent="$(cat "/proc/$pid/ppid" 2>/dev/null)" && [ "$parent" != 1 ] &&
      [ -r "/proc/$parent/winpid" ]; do
      pid="$parent"
    done
    cat "/proc/$pid/winpid"
  else
    echo "$$"
  fi
}

# Shells and the small programs between an agent and its shell.
shell_names='^(bash|sh|dash|zsh|fish|pwsh|powershell|cmd|conhost|env|timeout|nohup|setsid|winpty)(\.exe)?$'

# The holder, as "<pid> <start>": the first ancestor of this script that isn't a shell.
find_holder() {
  local pid line ppid start name i
  pid="$(self_pid)"
  for ((i = 0; i < 32; i++)); do
    line="$(awk -v p="$pid" '$1 == p {print; exit}' <<<"$process_table")"
    [ -n "$line" ] || return 1
    read -r _ ppid start name <<<"$line"
    if ! [[ "${name,,}" =~ $shell_names ]]; then
      echo "$pid $start"
      return
    fi
    pid="$ppid"
  done
  return 1
}

holder_alive() { awk -v p="$1" -v s="$2" '$1 == p && $3 == s {f = 1} END {exit !f}' <<<"$process_table"; }

# The T3 Code thread [id] is still open: neither archived nor settled. A harness that starts a
# process per turn (Codex, and claude.exe under a delegated T3 Code thread) leaves no process
# between turns, so the thread is what holds the lane. A thread nobody can ask about counts as
# open: no T3 CLI here, or one that fails or answers nothing. An unknown thread is closed.
thread_open() {
  local cli="${T3CODE_CLI_PATH:-}" shown
  [ "$1" != - ] && [ -n "$1" ] || return 1
  [ -n "$cli" ] || cli="$(command -v t3 2>/dev/null)" || return 0
  shown="$("$cli" thread show --json --messages 0 "$1" 2>/dev/null 9>&-)" || return 0
  shown="${shown//$'\r'/}"
  [ -n "$shown" ] || return 0
  [[ "$shown" =~ \"archived\":\ *false && "$shown" =~ \"settled\":\ *false ]]
}

# Work only this lane has: changed or new files, or commits on no remote. When git can't answer
# (a lock held by another git, a broken worktree), the lane counts as holding work.
holds_work() {
  local out
  out="$(git -C "$1" status --porcelain 2>/dev/null)" || return 0
  [ -z "$out" ] || return 0
  out="$(git -C "$1" rev-list -n 1 HEAD --not --remotes 2>/dev/null)" || return 0
  [ -n "$out" ]
}

# What [lane] holds, for a message: its branch and owner.
describe_lane() {
  local branch owner_text
  branch="$(git -C "$1" branch --show-current 2>/dev/null)" || true
  owner_text="$(cat "$(owner_file "$1")" 2>/dev/null)" || true
  echo "${branch:-detached}${owner_text:+, $owner_text}"
}

# The caller is the session take recorded as [lane]'s holder: the same T3 Code thread, or the
# same process. A lane with no holder recorded (taken before holders were) has no other holder.
held_by_caller() {
  local pid start base thread
  [ -e "$(holder_file "$1")" ] || return 0
  read -r pid start base thread <"$(holder_file "$1")"
  [ -n "${T3CODE_THREAD_ID:-}" ] && [ "$thread" = "$T3CODE_THREAD_ID" ] && return 0
  [ "$(find_holder)" = "$pid $start" ]
}

# Git wrote to [git dir]'s HEAD or its log within the last 24 hours.
touched_today() {
  local log="$1/logs/HEAD"
  [ -e "$log" ] || log="$1/HEAD"
  [ -z "$(find "$log" -mmin +1440 2>/dev/null)" ]
}

# The branch take recorded for [lane]; nothing when the lane was taken before it was recorded.
taken_branch() { sed -n 2p "$(holder_file "$1")" 2>/dev/null || true; }

# [lane] is still on the branch taken, and that branch's own commits reached origin/main since
# [base]. Main's first-parent commits are main's own: a branch at one only caught up with main.
# Whatever can't be told counts as not merged.
merged() {
  local lane="$1" base="$2" branch head mains
  branch="$(taken_branch "$lane")"
  [ -n "$branch" ] && [ "$(git -C "$lane" branch --show-current)" = "$branch" ] || return 1
  head="$(git -C "$lane" rev-parse -q --verify HEAD)" || return 1
  git -C "$lane" merge-base --is-ancestor "$head" origin/main 2>/dev/null || return 1
  mains="$(git -C "$lane" rev-list --first-parent origin/main "^$base" 2>/dev/null)" || return 1
  # At or behind where the lane began: nothing of its own.
  [ -n "$(git -C "$lane" rev-list -n 1 "$head" "^$base" 2>/dev/null)" ] || return 1
  [[ "$mains" != *"$head"* ]]
}

# A taken lane's state: active, parked, empty, or unknown (taken before holders were recorded,
# and written to within 24 hours). Reads git only when the holder can't settle it alone.
lane_state() {
  local lane="$1" gd pid start base thread
  gd="$(git_dir "$lane")"
  if [ -e "$(holder_file "$lane")" ]; then
    read -r pid start base thread <"$(holder_file "$lane")"
    if ! merged "$lane" "$base" && { holder_alive "$pid" "$start" || thread_open "$thread"; }; then
      echo active
      return
    fi
  elif touched_today "$gd"; then
    holds_work "$lane" && echo parked || echo unknown
    return
  fi
  holds_work "$lane" && echo parked || echo empty
}

# Records the calling agent as the holder of [lane], taken for [branch], and where it begins.
record_holder() {
  local holder
  holder="$(find_holder)" || { rm -f "$(holder_file "$1")"; return 0; }
  echo "$holder $(git -C "$1" rev-parse HEAD) ${T3CODE_THREAD_ID:--}"$'\n'"$2" >"$(holder_file "$1")"
}

# Resets [lane] and frees it, keeping node_modules. It refuses a lane that holds work, unless
# told "force" by a caller that already checked.
reset_lane() {
  if [ "${2:-}" != force ] && holds_work "$1"; then
    echo "lane.sh: $(basename "$1") holds changed files or commits on no remote ($(describe_lane "$1")); left as it is." >&2
    return 1
  fi
  git -C "$1" reset -q --hard
  git -C "$1" clean -q -fdx -e node_modules
  git -C "$1" switch -q --detach
  rm -f "$(holder_file "$1")"
}

# Takes over an empty lane.
reuse_lane() {
  local lane="$1"
  echo "lane.sh: reusing $(basename "$lane"), empty ($(describe_lane "$lane"))." >&2
  # Checked again: its thread may have reopened, or its holder written, since lane_state looked.
  if [ "$(lane_state "$lane")" != empty ]; then
    echo "lane.sh: $(basename "$lane") is in use again; left as it is." >&2
    return 1
  fi
  reset_lane "$lane" || return 1
  rm -f "$(owner_file "$lane")"
  open_lane "$lane" "$2"
}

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

# Prints the path of [lane], a free one, making it on first use from [base]. A lane nobody owns
# that still holds work (its owner file lost while someone edits) is left to whoever has it.
open_lane() {
  if [ ! -e "$1" ]; then
    git worktree add -q --detach "$1" "$2" || return 1
  elif holds_work "$1"; then
    echo "lane.sh: skipping $(basename "$1"): nobody owns it, but it holds changed files or commits on no remote ($(describe_lane "$1"))." >&2
    return 1
  fi
  echo "$1"
}

# Chooses the first free lane of the base; past it, while the machine has room, a free lane
# already made, else a new one. Prints its path, or why there is none on stderr.
choose_lane() {
  local n lane problems
  for ((n = 1; n <= base_lanes; n++)); do
    lane="$(lane_path "$n")"
    lane_is_free "$lane" && open_lane "$lane" "$1" && return
  done
  # An empty lane, made already, before one past the base.
  for ((n = 1; n <= ceiling; n++)); do
    lane="$(lane_path "$n")"
    [ -e "$lane/.git" ] && ! lane_is_free "$lane" && [ "$(lane_state "$lane")" = empty ] &&
      reuse_lane "$lane" "$1" && return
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
    [ -e "$lane" ] && lane_is_free "$lane" && open_lane "$lane" "$1" && return
  done
  for ((n = base_lanes + 1; n <= ceiling; n++)); do
    lane="$(lane_path "$n")"
    [ -e "$lane" ] || { open_lane "$lane" "$1" && return; }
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

# A take that fails after choosing a lane detaches the lane and frees it again.
taken=""
unclaim_on_failure() {
  [ "$?" -ne 0 ] && [ -n "$taken" ] || return 0
  git -C "$taken" switch -q --detach 2>/dev/null || true
  rm -f "$(holder_file "$taken")" "$(owner_file "$taken")"
}

# Gives [branch] back from [lane], its work untouched, once nobody holds that lane any more.
# Any other worktree, or a lane still active, keeps it. A free lane on the branch is a take killed
# before it wrote the owner: its caller finishes it, install included.
reclaim() {
  local branch="$1" lane="$2" unfinished=""
  load_processes
  [[ "${lane%/}" == "$lane_root"/lane-* ]] || die "$branch is already checked out in $lane."
  if lane_is_free "$lane" && held_by_caller "$lane"; then
    unfinished=1
  elif lane_is_free "$lane" || [ "$(lane_state "$lane")" = active ]; then
    die "$branch is already checked out in $lane."
  fi
  echo "$owner" >"$(owner_file "$lane")"
  enable_hooks "$lane"
  record_holder "$lane" "$branch"
  unlock_lanes
  [ -z "$unfinished" ] || install_if_changed "$lane" --offline
  echo "$lane"
}

enable_hooks() {
  # Without this extension --worktree writes to the shared config.
  git -C "$1" config --local extensions.worktreeConfig true
  git -C "$1" config --worktree core.hooksPath .githooks
}

take() {
  local branch="$1" base="${2:-origin/main}" holder lane
  # Pruned: GitHub deletes a merged branch, and a copy left here would pass for the branch itself
  # and block new names under it.
  [ -n "$(checked_out_in "$branch")" ] || git fetch -q --prune origin
  lock_lanes
  holder="$(checked_out_in "$branch")"
  if [ -n "$holder" ]; then
    reclaim "$branch" "$holder"
    return
  fi
  git rev-parse -q --verify "$base^{commit}" >/dev/null || die "$base is not a commit."
  trap unclaim_on_failure EXIT
  load_processes
  taken="$(choose_lane "$base")" || exit 1
  if branch_exists "$branch"; then
    git -C "$taken" switch -q "$branch"
  else
    git -C "$taken" switch -q --no-track -c "$branch" "$base"
  fi
  enable_hooks "$taken"
  record_holder "$taken" "$branch"
  if ! claim "$taken"; then
    # Only a copy of this script from before the lock can get here first; the lane is its.
    lane="$taken" taken=""
    die "$(basename "$lane") was taken meanwhile ($(describe_lane "$lane")); try again."
  fi
  unlock_lanes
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

# Frees [lane] only for whoever took it: on [branch] when named, if that is the branch taken, else
# held by the caller or by nobody still active. Work on it is discarded only with "force".
release() {
  local lane name current recorded branch="$2" force="$3"
  lane="$(lane_named "$1")"
  # A merged branch gone from origin leaves its commits only on main, which may not be here yet.
  # Fetched before the lock, so a slow network holds up nobody else.
  [ "$force" = force ] || ! holds_work "$lane" || git fetch -q --prune origin || true
  lock_lanes
  name="$(basename "$lane")"
  if [ ! -e "$(owner_file "$lane")" ]; then
    echo "lane.sh: $name is already free; left as it is." >&2
    return 0
  fi
  current="$(git -C "$lane" branch --show-current)"
  load_processes
  recorded="$(taken_branch "$lane")"
  if [ -n "$branch" ] && [ "$current" != "$branch" ]; then
    die "$name is now on ${current:-a detached HEAD} ($(describe_lane "$lane")), not $branch; left as it is."
  fi
  # Naming the branch taken shows whose lane it is; one its holder only switched to doesn't.
  if [ -n "$branch" ] && [ "${recorded:-$branch}" = "$branch" ]; then
    :
  elif ! held_by_caller "$lane" && [ "$(lane_state "$lane")" = active ]; then
    die "$name is held by another session ($(describe_lane "$lane")); left as it is. If you took it, name the branch you took it for, with the lane on it: lane.sh release $name ${recorded:-<branch>}."
  fi
  if [ "$force" != force ] && holds_work "$lane"; then
    die "$name holds changed files or commits on no remote ($(describe_lane "$lane")); push them, or add --force to discard them."
  fi
  reset_lane "$lane" force
  rm -f "$(owner_file "$lane")"
}

list() {
  local n lane
  load_processes
  for ((n = 1; n <= ceiling; n++)); do
    lane="$(lane_path "$n")"
    # Past the base, only the lanes made so far.
    [ "$n" -le "$base_lanes" ] || [ -e "$lane" ] || continue
    if lane_is_free "$lane"; then
      echo "lane-$n  free"
    else
      echo "lane-$n  $(git -C "$lane" branch --show-current)  $(lane_state "$lane")  $(cat "$(owner_file "$lane")")"
    fi
  done
}

# The main checkout follows main; nobody edits in it, so its uncommitted changes are discarded.
# Untracked files stay, since .worktrees and node_modules live there.
main_checkout() {
  local main
  main="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"
  git -C "$main" fetch -q --prune origin
  git -C "$main" switch -q --discard-changes -C main origin/main 2>/dev/null ||
    git -C "$main" switch -q --discard-changes --detach origin/main
  install_if_changed "$main"
}

case "${1:-}" in
  take) [ "$#" -ge 2 ] || die "usage: lane.sh take <branch> [<base>]"; take "$2" "${3:-}" ;;
  release)
    shift
    release_args=() release_force=""
    for arg; do
      if [ "$arg" = --force ]; then release_force=force; else release_args+=("$arg"); fi
    done
    [ "${#release_args[@]}" -ge 1 ] && [ "${#release_args[@]}" -le 2 ] ||
      die "usage: lane.sh release <lane> [<branch>] [--force]"
    release "${release_args[0]}" "${release_args[1]:-}" "$release_force"
    ;;
  sync)
    [ "$#" -eq 2 ] || die "usage: lane.sh sync <lane>"
    install_if_changed "$(lane_named "$2")" --offline
    ;;
  list) list ;;
  main) main_checkout ;;
  *) sed -n 3,34p "$0" >&2; exit 64 ;;
esac
