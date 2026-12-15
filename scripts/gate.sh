#!/usr/bin/env bash
# The gate: proves an integration branch passes CI on main before it lands (#1905).
#   scripts/gate.sh setup     prepare WSL once: a clone at ~/wave-gate, Node per .node-version,
#                             pnpm per packageManager, Rust, JDK 21, the Android SDK, Playwright's
#                             Chromium and the system packages the Linux CI jobs install
#   scripts/gate.sh setup-windows  prepare Windows once: JDK 21 and Rust's MSVC toolchain
#   scripts/gate.sh <branch> [--again]
#                             merge origin/<branch> with the newest origin/main in that clone, run
#                             scripts/ci/check.sh all --full there, then in the branch's lane here
#                             the jobs CI also runs on Windows and those WSL skipped; a job only a
#                             release run can check, or one that shows windows, is skipped by design
# Prints one line per job and, for each failure, its log and last lines. Exit codes: 0 every job
# passed; 1 a job failed, or setup is missing or unfinished; 2 the branch conflicts with
# origin/main; 4 the branch moved on or was deleted while its gate waited, so nothing ran; 64
# usage, or no lane has the branch. WAVE_GATE_DISTRO names the WSL distro (default Ubuntu). Run
# from Git Bash.
# One gate runs at a time in WSL, in the order they arrived; a waiting one says how many are ahead
# (#2007). Each commit keeps its WSL attempts and logs: a recent pass is shown again, while a
# failure starts a new attempt that reuses only valid passes. A "reuse" line names the unit and
# time of its proof. --again runs every job and shard anew.
set -euo pipefail

distro="${WAVE_GATE_DISTRO:-Ubuntu}"
tail_lines=20
# How long a commit's WSL result stands for a rerun, in minutes.
reuse_minutes=120
# The jobs desktop.yml's matrix also runs on Windows; check-script.test.ts keeps this in step.
windows_legs="desktop-checks desktop-build desktop-app"
# Of those, the ones that open windows and play sound on the owner's desktop, which a gate never
# does: CI's Windows runner checks them.
windows_shown="desktop-app"
msvc=stable-x86_64-pc-windows-msvc

die() {
  if [ "${WAVE_GATE_DELIVERY_ACTIVE:-}" = 1 ]; then
    if ! (cd "$lane" && WAVE_DELIVERY_TICKET="${WAVE_DELIVERY_TICKET:-${ticket:-}}" \
      WAVE_DELIVERY_IDENTITY="${WAVE_DELIVERY_IDENTITY:-${branch:-local-gate}}" \
      WAVE_DELIVERY_CANDIDATE="${WAVE_DELIVERY_CANDIDATE:-${candidate:-$(git -C "$lane" rev-parse HEAD)}}" \
      WAVE_DELIVERY_BASE="${WAVE_DELIVERY_BASE:-${pinned_base:-}}" \
      WAVE_DELIVERY_ATTEMPT="${WAVE_DELIVERY_ATTEMPT:-${attempt:-1}}" \
      WAVE_DELIVERY_WORKFLOW=local-gate WAVE_DELIVERY_OUTCOME=failure node scripts/ci/delivery-event.ts completed local-gate); then
      echo "gate.sh: failed to record gate failure event" >&2
    fi
    WAVE_GATE_DELIVERY_ACTIVE=0
  fi
  echo "gate.sh: $1" >&2
  exit "${2:-1}"
}

finish_gate() {
  local status="$1" outcome=failure
  trap - EXIT
  git -C "$lane" merge --abort >/dev/null 2>&1 || true
  [ "$status" -eq 0 ] && outcome=success
  if [ "${WAVE_GATE_DELIVERY_ACTIVE:-}" = 1 ]; then
    if ! (cd "$lane" && WAVE_DELIVERY_TICKET="${WAVE_DELIVERY_TICKET:-}" \
      WAVE_DELIVERY_IDENTITY="${WAVE_DELIVERY_IDENTITY:-$branch}" \
      WAVE_DELIVERY_CANDIDATE="${WAVE_DELIVERY_CANDIDATE:-$(git -C "$lane" rev-parse HEAD)}" \
      WAVE_DELIVERY_BASE="${WAVE_DELIVERY_BASE:-}" \
      WAVE_DELIVERY_ATTEMPT="${WAVE_DELIVERY_ATTEMPT:-1}" \
      WAVE_DELIVERY_WORKFLOW=local-gate WAVE_DELIVERY_OUTCOME="$outcome" \
      node scripts/ci/delivery-event.ts completed local-gate); then
      echo "gate.sh: failed to record gate completion event" >&2
    fi
  fi
  WAVE_GATE_DELIVERY_ACTIVE=0
  exit "$status"
}

# A path Windows can open: WSL's through \\wsl.localhost, Git Bash's as C:/...
display_path() {
  if [ -n "${WSL_DISTRO_NAME:-}" ]; then
    echo "//wsl.localhost/$WSL_DISTRO_NAME$1"
  elif command -v cygpath >/dev/null 2>&1; then
    cygpath -m "$1"
  else
    echo "$1"
  fi
}

# Splits check.sh's output at its result lines ("check.sh: <job> passed|failed|skipped ...") into
# one log per job, and prints a line per job: pass, or FAIL with the log and its last lines. A
# skipped job comes out as "skip <job> <reason>" for the caller to match across Linux and Windows.
# Sets `failed` when a job failed, or when check.sh failed without naming a job.
report() {
  local side="$1" log="$2" status="$3" dir="$4" what="$5" found=0 bad=0 st job file reason
  while IFS=$'\t' read -r st job file reason; do
    found=1
    case "$st" in
      passed) printf 'pass  %-7s  %s\n' "$side" "$job" ;;
      reused) printf 'reuse %-7s  %s  passed at %s\n' "$side" "$job" "$reason" ;;
      failed)
        printf 'FAIL  %-7s  %s  log: %s\n' "$side" "$job" "$(display_path "$file")"
        tail -n "$tail_lines" "$file" | sed 's/^/      /'
        bad=1
        ;;
      skipped) printf 'skip %s %s\n' "$job" "$reason" ;;
    esac
  done < <(awk -v dir="$dir" -v side="$side" '
    { buf[n++] = $0 }
    /^check\.sh: [a-z0-9-]+ (passed|failed|skipped|reused)/ {
      file = dir "/" side "-" $2 ".log"
      printf "" > file
      for (i = 0; i < n; i++) print buf[i] > file
      close(file)
      n = 0
      reason = $0
      sub(/^check\.sh: [^ ]+ [a-z]+ ?/, "", reason)
      printf "%s\t%s\t%s\t%s\n", $3, $2, file, reason
    }' "$log")
  if [ "$found" = 0 ] || { [ "$status" != 0 ] && [ "$bad" = 0 ]; }; then
    if [ "$status" = 0 ]; then
      printf 'pass  %-7s  check.sh %s\n' "$side" "$what"
    else
      printf 'FAIL  %-7s  check.sh %s exited %s  log: %s\n' "$side" "$what" "$status" \
        "$(display_path "$log")"
      tail -n "$tail_lines" "$log" | sed 's/^/      /'
      bad=1
    fi
  fi
  if [ "$bad" = 1 ]; then failed=1; fi
}

## Inside WSL. The script arrives on stdin, so nothing here reads stdin (main runs on /dev/null).

wsl_env() {
  state="$HOME/.wave-gate"
  clone="$HOME/wave-gate"
  # Windows' PATH entries (/mnt/c/...) would bring Windows' node and pnpm in.
  PATH="$state/node/bin:$state/jdk/bin:$HOME/.cargo/bin:$(printf %s "$PATH" | tr : '\n' |
    grep -v '^/mnt/' | paste -sd: -)"
  export PATH CI=true
  # WSLg would carry the desktop app's windows and sound to the owner's screen and speakers:
  # no display but xvfb-run's, and a sound server that doesn't exist.
  unset DISPLAY WAYLAND_DISPLAY
  export PULSE_SERVER=unix:/nonexistent/pulse SDL_AUDIODRIVER=dummy WAVE_SILENT_AUDIO=1
  if [ -d "$state/jdk" ]; then export JAVA_HOME="$state/jdk"; fi
  if [ -d "$state/android-sdk" ]; then export ANDROID_HOME="$state/android-sdk"; fi
  mkdir -p "$state"
}

node_pin() { tr -d ' \r\n' <.node-version | sed 's/^v//'; }
pnpm_pin() { sed -n 's/.*"packageManager": *"pnpm@\([^"+]*\).*/\1/p' package.json; }
node_matches() {
  local have
  have="$(node -v 2>/dev/null || true)"
  [ "$have" = "v$1" ] || [[ "$have" == "v$1."* ]]
}

# Takes a ticket in $state/queue and waits until it is the oldest whose owner still runs and the
# lock on fd 9 is free: flock alone lets any waiter in next, so a gate could wait behind ones that
# queued after it. Says how many gates are ahead and which one runs, each time that changes.
wait_turn() {
  local queue="$state/queue" t ahead said="" line running
  mkdir -p "$queue"
  ticket="$queue/$(date +%s%N).$BASHPID"
  : >"$ticket"
  trap 'rm -f "$ticket"' EXIT
  if [ "${WAVE_GATE_DELIVERY_ACTIVE:-}" = 1 ]; then
    if ! WAVE_DELIVERY_IDENTITY="local-gate:$WAVE_DELIVERY_CANDIDATE" WAVE_DELIVERY_WORKFLOW=local-gate:WSL \
      node "$clone/scripts/ci/delivery-event.ts" queued local-gate-queue; then
      echo "gate.sh: failed to record WSL queue event" >&2
    fi
  fi
  while :; do
    ahead=0
    for t in "$queue"/*; do
      if [ ! -e "$t" ] || [ "$t" = "$ticket" ]; then continue; fi
      if ! kill -0 "${t##*.}" 2>/dev/null; then
        rm -f "$t"
      elif [[ "$t" < "$ticket" ]]; then
        ahead=$((ahead + 1))
      fi
    done
    if [ "$ahead" = 0 ] && flock -n 9; then
      rm -f "$ticket"
      if [ "${WAVE_GATE_DELIVERY_ACTIVE:-}" = 1 ]; then
        if ! WAVE_DELIVERY_IDENTITY="local-gate:$WAVE_DELIVERY_CANDIDATE" WAVE_DELIVERY_WORKFLOW=local-gate:WSL \
          node "$clone/scripts/ci/delivery-event.ts" started local-gate-queue; then
          echo "gate.sh: failed to record WSL start event" >&2
        fi
      fi
      return 0
    fi
    running="$(cat "$state/running" 2>/dev/null || true)"
    line="gate.sh: waiting in WSL behind $((ahead > 0 ? ahead : 1)) gate(s)${running:+; running: $running}"
    if [ "$line" != "$said" ]; then
      echo "$line" >&2
      said="$line"
    fi
    sleep 2
  done
}

# Waits its turn after any other gate or setup, then runs [$@] holding the lock until it returns.
# [$label] names it to the gates waiting behind. Only this shell keeps the lock's descriptors:
# [$@] runs with them closed, so a process it leaves running (a Gradle daemon, xvfb-run's Xvfb)
# can't hold a lock after the gate exits (#1988).
locked() {
  local label="$1" status
  shift
  exec 9>"$state/gate.lock"
  wait_turn
  echo "$label since $(date +%H:%M)" >"$state/running"
  # Not under || : that would turn errexit off inside the subshell.
  set +e
  (
    set -e
    exec 8>&- 9>&-
    "$@"
  )
  status=$?
  set -e
  rm -f "$state/running"
  exec 9>&-
  return "$status"
}

# A result belongs to both sides of the merge. Check the remote without touching the
# checkout, which another gate may have locked. Any uncertainty means taking a new turn.
same_merge() {
  local run="$1" branch="$2" sha="$3" refs
  [ -s "$run/main" ] || return 1
  refs="$(git -C "$clone" ls-remote --refs origin refs/heads/main "refs/heads/$branch")" || return 1
  grep -Fqx -- "$sha"$'\t'"refs/heads/$branch" <<<"$refs" &&
    grep -Fqx -- "$(cat "$run/main")"$'\t'refs/heads/main <<<"$refs"
}

# Join an active run. Later calls revalidate each proof, even after a successful Linux leg.
in_wsl_run() {
  local branch="$1" sha="$2" again="${3:-}" store_win="${4:-}" base="${5:-}" ticket="${6:-}" runs run status attempt attempt_dir count joined=false
  wsl_env
  export WAVE_GATE_DELIVERY_ACTIVE=0 WAVE_DELIVERY_CANDIDATE="$sha"
  if [ -n "$store_win" ]; then
    export WAVE_DELIVERY_STORE="$(wslpath -u "$store_win")" WAVE_GATE_DELIVERY_ACTIVE=1
  fi
  export WAVE_DELIVERY_TICKET="$ticket"
  [ -n "$base" ] || base="$(git -C "$clone" rev-parse origin/main 2>/dev/null || true)"
  export WAVE_DELIVERY_BASE="$base"
  [ -d "$clone/.git" ] || die "no clone at $clone in WSL; run scripts/gate.sh setup first" 3
  runs="$state/runs"
  mkdir -p "$runs"
  find "$runs" -mindepth 1 -maxdepth 1 -mmin +1440 -exec rm -rf {} + 2>/dev/null || true
  run="$runs/$sha"
  mkdir -p "$run/attempts"
  count="$(find "$run/attempts" -mindepth 1 -maxdepth 1 -type d | wc -l | tr -d ' ')"
  attempt="$(printf '%04d' "$((count + 1))")"
  export WAVE_DELIVERY_ATTEMPT="$((count + 1))" WAVE_DELIVERY_IDENTITY="local-gate:$sha"
  exec 8>"$run.lock"
  if ! flock -n 8; then
    echo "gate.sh: a gate of $branch at ${sha:0:9} is already queued or running; waiting for its result" >&2
    if [ "$WAVE_GATE_DELIVERY_ACTIVE" = 1 ]; then
      if ! WAVE_DELIVERY_WORKFLOW=local-gate:WSL node "$clone/scripts/ci/delivery-event.ts" queued local-gate-join; then
        echo "gate.sh: failed to record joined gate queue event" >&2
      fi
    fi
    flock 8
    joined=true
    if [ "$WAVE_GATE_DELIVERY_ACTIVE" = 1 ]; then
      if ! WAVE_DELIVERY_WORKFLOW=local-gate:WSL node "$clone/scripts/ci/delivery-event.ts" started local-gate-join; then
        echo "gate.sh: failed to record joined gate start event" >&2
      fi
    fi
  fi
  if [ "$again" != --again ] && [ -f "$run/status" ] &&
    [ -n "$(find "$run/status" -mmin -"$reuse_minutes")" ] && same_merge "$run" "$branch" "$sha"; then
    status="$(cat "$run/status")"
    if $joined && [ "$status" = 0 ]; then
      echo "gate.sh: $branch at ${sha:0:9} was gated at $(date -r "$run/status" +%H:%M)," \
        "merged with origin/main at $(cat "$run/main" 2>/dev/null || echo ?); its result:" >&2
      if [ "$WAVE_GATE_DELIVERY_ACTIVE" = 1 ]; then
        if ! WAVE_DELIVERY_WORKFLOW=local-gate:WSL WAVE_DELIVERY_OUTCOME=success \
          node "$clone/scripts/ci/delivery-event.ts" reused local-gate-result; then
          echo "gate.sh: failed to record gate reuse event" >&2
        fi
      fi
      cat "$run/out"
      exit 0
    fi
    [ "$status" = 0 ] || echo "gate.sh: retrying failed or incomplete units from the prior attempt; its logs are in" \
      "$(display_path "$run/attempts")" >&2
  fi
  rm -f "$run/status"
  attempt_dir="$run/attempts/$attempt"
  mkdir -p "$attempt_dir"
  set +e
  locked "$branch" run_locked "$branch" "$sha" "$run" "$attempt_dir" "$again" | tee "$attempt_dir/out.part"
  status="${PIPESTATUS[0]}"
  set -e
  # A pass or a failed job stands for the commit; a conflict or a moved branch depends on the
  # moment, so a rerun checks again.
  if [ "$status" = 0 ] || [ "$status" = 1 ]; then
    mv "$attempt_dir/out.part" "$attempt_dir/out"
    cp "$attempt_dir/out" "$run/out"
    echo "$status" >"$run/status"
  fi
  exit "$status"
}

run_locked() {
  local branch="$1" sha="$2" run="$3" attempt_dir="$4" again="$5" logs status now
  cd "$clone"
  git fetch -q --prune origin
  now="$(git rev-parse -q --verify "origin/$branch^{commit}" || true)"
  [ -n "$now" ] || die "origin no longer has $branch; nothing ran" 4
  [ "$now" = "$sha" ] ||
    die "$branch moved to ${now:0:9} while this gate of ${sha:0:9} waited; nothing ran" 4
  git merge --abort >/dev/null 2>&1 || true
  git reset -q --hard
  git clean -qffd
  git checkout -q --detach "$sha"
  if ! git -c user.name="Wave gate" -c user.email=gate@wave.invalid \
    merge -q --no-edit origin/main >/dev/null 2>&1; then
    local files
    files="$(git diff --name-only --diff-filter=U | paste -sd' ' -)"
    git merge --abort >/dev/null 2>&1 || true
    echo "FAIL  merge    $branch conflicts with origin/main in: ${files:-?}"
    exit 2
  fi
  [ -f scripts/ci/check.sh ] || die "scripts/ci/check.sh is missing on $branch merged with main" 3
  node_matches "$(node_pin)" || die "Node in WSL isn't $(node_pin); run scripts/gate.sh setup" 3
  [ "$(pnpm --version 2>/dev/null)" = "$(pnpm_pin)" ] ||
    die "pnpm in WSL isn't $(pnpm_pin); run scripts/gate.sh setup" 3

  logs="$attempt_dir/logs"
  mkdir -p "$logs"
  git rev-parse origin/main >"$run/main"
  export WAVE_DELIVERY_CANDIDATE="$sha" WAVE_DELIVERY_BASE="$(cat "$run/main")"
  export WAVE_DELIVERY_IDENTITY="$branch" WAVE_DELIVERY_ATTEMPT="${attempt_dir##*/}"
  echo "base $(cat "$run/main")"
  echo "tree $(git rev-parse HEAD^{tree})"
  echo "gate.sh: $branch merged with origin/main at $(git rev-parse --short HEAD) in WSL" >&2
  if ! pnpm install --frozen-lockfile >"$logs/install.log" 2>&1; then
    printf 'FAIL  %-7s  %s  log: %s\n' linux install "$(display_path "$logs/install.log")"
    tail -n "$tail_lines" "$logs/install.log" | sed 's/^/      /'
    exit 1
  fi
  status=0
  WAVE_GATE_PROOFS="$state/proofs" WAVE_GATE_AGAIN="$again" \
    bash scripts/ci/check.sh all --full >"$logs/linux.log" 2>&1 || status=$?
  failed=0
  report linux "$logs/linux.log" "$status" "$logs" "all --full"
  exit "$failed"
}

setup_node() {
  local pin version tmp
  pin="$(node_pin)"
  if node_matches "$pin"; then return; fi
  version="$(curl -fsSL https://nodejs.org/dist/index.json | grep -oE '"version":"v[0-9.]+"' |
    sed 's/.*"v//; s/"$//' | grep -E "^${pin//./\\.}(\\.|$)" | head -n 1)"
  [ -n "$version" ] || die "no Node release matches .node-version ($pin)"
  echo "gate.sh: installing Node $version" >&2
  tmp="$(mktemp -d)"
  local archive="node-v$version-linux-x64.tar.gz"
  curl -fsSL -o "$tmp/$archive" "https://nodejs.org/dist/v$version/$archive"
  curl -fsSL "https://nodejs.org/dist/v$version/SHASUMS256.txt" | grep " $archive\$" |
    (cd "$tmp" && sha256sum -c --quiet -)
  rm -rf "$state/node-v$version"
  mkdir -p "$state/node-v$version"
  tar -xzf "$tmp/$archive" -C "$state/node-v$version" --strip-components=1
  ln -sfn "node-v$version" "$state/node"
  rm -rf "$tmp"
}

setup_pnpm() {
  local version
  version="$(pnpm_pin)"
  if [ "$(pnpm --version 2>/dev/null)" = "$version" ]; then return; fi
  echo "gate.sh: installing pnpm $version" >&2
  npm install -g --silent "pnpm@$version" >/dev/null
}

setup_rust() {
  if ! command -v rustup >/dev/null 2>&1; then
    echo "gate.sh: installing Rust" >&2
    curl --proto '=https' --tlsv1.2 -fsSL https://sh.rustup.rs |
      sh -s -- -y --profile minimal --no-modify-path >/dev/null
  fi
  # The runner's Rust is the newest stable.
  rustup toolchain install stable --profile minimal --no-self-update >/dev/null 2>&1
}

# Desktop's JVM build uses Temurin 21, as setup-java does in desktop.yml.
setup_jdk() {
  if [ -x "$state/jdk/bin/java" ]; then return; fi
  echo "gate.sh: installing Temurin JDK 21" >&2
  local tmp
  tmp="$(mktemp -d)"
  curl -fsSL -o "$tmp/jdk.tar.gz" \
    https://api.adoptium.net/v3/binary/latest/21/ga/linux/x64/jdk/hotspot/normal/eclipse
  rm -rf "$state/jdk-21"
  mkdir -p "$state/jdk-21"
  tar -xzf "$tmp/jdk.tar.gz" -C "$state/jdk-21" --strip-components=1
  ln -sfn jdk-21 "$state/jdk"
  rm -rf "$tmp"
}

# The Android SDK ubuntu-latest has, for native-tests: the command-line tools and their licenses
# accepted, so Gradle fetches the platform, build tools and NDK the build names.
setup_android() {
  local sdk="$state/android-sdk" tmp
  if [ ! -x "$sdk/cmdline-tools/latest/bin/sdkmanager" ]; then
    echo "gate.sh: installing the Android command-line tools" >&2
    tmp="$(mktemp -d)"
    curl -fsSL -o "$tmp/tools.zip" \
      https://dl.google.com/android/repository/commandlinetools-linux-13114758_latest.zip
    unzip -q "$tmp/tools.zip" -d "$tmp"
    rm -rf "$sdk/cmdline-tools"
    mkdir -p "$sdk/cmdline-tools"
    mv "$tmp/cmdline-tools" "$sdk/cmdline-tools/latest"
    rm -rf "$tmp"
  fi
  (yes 2>/dev/null || true) | JAVA_HOME="$state/jdk" \
    "$sdk/cmdline-tools/latest/bin/sdkmanager" --sdk_root="$sdk" --licenses >/dev/null 2>&1 || true
}

# What ubuntu-latest has or the Linux jobs apt-get install: Desktop's audio headers, D-Bus,
# playerctl and FUSE (desktop.yml), the virtual display, and Chromium's libraries for Canvas
# (Playwright's install-deps).
setup_packages() {
  local fuse=libfuse2t64 browser wanted missing="" name
  apt-cache show libfuse2t64 >/dev/null 2>&1 || fuse=libfuse2
  browser="$(pnpm --filter @wave/mobile exec playwright install-deps --dry-run chromium 2>/dev/null |
    grep 'apt-get install' | sed 's/.*--no-install-recommends//; s/["'\''].*//' || true)"
  wanted="build-essential pkg-config ca-certificates curl git unzip zip xz-utils xvfb dbus playerctl"
  wanted="$wanted libasound2-dev libdbus-1-dev $fuse $browser"
  for name in $(printf '%s\n' $wanted | awk '!seen[$0]++'); do
    dpkg-query -W -f='${Status}' "$name" 2>/dev/null | grep -q 'ok installed' ||
      missing="$missing $name"
  done
  if [ -z "$missing" ]; then
    echo "gate.sh: every system package is installed" >&2
  else
    echo "gate.sh: installing$missing" >&2
    as_root apt-get update -qq >/dev/null
    # shellcheck disable=SC2086
    as_root apt-get install -y -qq --no-install-recommends $missing >/dev/null
  fi
}

# Root without a password: WSL's interop starts the distro as root from inside it.
as_root() {
  if sudo -n true 2>/dev/null; then
    sudo -n env DEBIAN_FRONTEND=noninteractive "$@"
  else
    wsl.exe -d "$WSL_DISTRO_NAME" -u root --exec env DEBIAN_FRONTEND=noninteractive "$@"
  fi
}

in_wsl_setup() {
  wsl_env
  locked setup setup_locked "$1"
}

setup_locked() {
  local url="$1"
  if [ -d "$clone/.git" ]; then
    git -C "$clone" fetch -q --prune origin
  else
    echo "gate.sh: cloning $url into $clone" >&2
    git clone -q "$url" "$clone"
  fi
  cd "$clone"
  git merge --abort >/dev/null 2>&1 || true
  git reset -q --hard
  git clean -qffd
  git checkout -q --detach origin/main
  setup_node
  setup_pnpm
  setup_rust
  setup_jdk
  setup_android
  echo "gate.sh: installing dependencies on origin/main" >&2
  pnpm install --frozen-lockfile >"$state/setup-install.log" 2>&1 ||
    die "pnpm install failed; see $(display_path "$state/setup-install.log")"
  pnpm --filter @wave/mobile exec playwright install --only-shell chromium >/dev/null
  echo "gate.sh: node $(node -v), pnpm $(pnpm --version), $(rustc -V 2>/dev/null || echo 'no rustc')," \
    "java $("$state/jdk/bin/java" -version 2>&1 | head -n 1)" >&2
  setup_packages || exit 1
  echo "gate.sh: setup done"
}

## On Windows, in Git Bash.

in_wsl() {
  MSYS_NO_PATHCONV=1 wsl.exe -d "$distro" --exec bash -s -- --in-wsl "$@" <"$self"
}

windows_setup() {
  local url
  url="$(git remote get-url origin)"
  url="${url/#git@github.com:/https://github.com/}"
  in_wsl setup "$url"
}

unix_path() { cygpath -u "$1" 2>/dev/null || echo "$1"; }
windows_path() { cygpath -m "$1" 2>/dev/null || echo "$1"; }
# Where the gate keeps Windows' tools, beside the user's other programs.
windows_tools() { echo "$(unix_path "${LOCALAPPDATA:-$HOME/AppData/Local}")/wave-gate"; }

# Windows' toolchains for the desktop's Windows legs, as desktop.yml's runner has them: Temurin 21
# for the JVM build, and Rust's MSVC toolchain, which links with Visual Studio's C++ build tools.
# Those the owner installs; the rest goes in the user's own folders.
windows_setup_tools() {
  local tools tmp vswhere
  tools="$(windows_tools)"
  mkdir -p "$tools"
  if [ ! -e "$tools/jdk-21/bin/java.exe" ]; then
    echo "gate.sh: installing Temurin JDK 21 in $tools" >&2
    tmp="$(mktemp -d)"
    curl -fsSL -o "$tmp/jdk.zip" \
      https://api.adoptium.net/v3/binary/latest/21/ga/windows/x64/jdk/hotspot/normal/eclipse
    (cd "$tmp" && "$(unix_path "${SYSTEMROOT:-C:/Windows}")/System32/tar.exe" -xf jdk.zip)
    rm -rf "$tools/jdk-21"
    mv "$tmp"/jdk-21* "$tools/jdk-21"
    rm -rf "$tmp"
  fi
  rustup toolchain install "$msvc" --profile minimal --no-self-update >/dev/null 2>&1 ||
    die "rustup couldn't install $msvc"
  vswhere="${WAVE_GATE_VSWHERE:-/c/Program Files (x86)/Microsoft Visual Studio/Installer/vswhere.exe}"
  if [ -n "$("$vswhere" -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 \
    -property installationPath 2>/dev/null)" ]; then
    echo "gate.sh: Windows setup done"
  else
    echo "gate.sh: Windows setup is done except Visual Studio's C++ build tools, which need the owner. Run:"
    echo '  winget install --id Microsoft.VisualStudio.2022.BuildTools --silent --override "--wait --quiet --norestart --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"'
    return 1
  fi
}

windows_gate() {
  local branch="$1" again="$2" lane linux=0 status=0 out logs skips job reason attempt candidate pinned_base ticket
  lane="$(git worktree list --porcelain | awk -v ref="branch refs/heads/$branch" \
    '/^worktree /{path=substr($0, 10)} $0==ref{print path}')"
  [ -n "$lane" ] ||
    die "no lane has $branch checked out; run scripts/lane.sh take $branch first" 64
  [ -f "$lane/scripts/ci/check.sh" ] ||
    die "scripts/ci/check.sh is missing in $lane; it comes with #1904, so nothing ran"
  local delivery_store="" store_check
  store_check="${WAVE_DELIVERY_STORE:-${LOCALAPPDATA:-$HOME/AppData/Local}/Wave/delivery-events.jsonl}"
  if [ -n "${WAVE_DELIVERY_SCOPE:-}" ] ||
    [ -f "${store_check%delivery-events.jsonl}active-scope.json" ] ||
    { command -v cygpath >/dev/null && [ -f "$(cygpath -u "${store_check%delivery-events.jsonl}active-scope.json")" ]; }; then
    delivery_store="$(cygpath -w "$store_check" 2>/dev/null || echo "$store_check")"
    WAVE_GATE_DELIVERY_ACTIVE=1
  else
    WAVE_GATE_DELIVERY_ACTIVE=0
  fi
  attempt="$(date +%s)$$"
  ticket="$(sed -nE 's#^(feat|fix)/([0-9]+)-.*#\2#p' <<<"$branch")"
  export WAVE_DELIVERY_TICKET="$ticket"
  candidate="$(git -C "$lane" rev-parse HEAD)"
  pinned_base="$(git -C "$lane" rev-parse origin/main 2>/dev/null || true)"
  if [ "$WAVE_GATE_DELIVERY_ACTIVE" = 1 ]; then
    if ! (cd "$lane" && WAVE_DELIVERY_TICKET="$ticket" WAVE_DELIVERY_IDENTITY="$branch" WAVE_DELIVERY_CANDIDATE="$candidate" WAVE_DELIVERY_BASE="$pinned_base" WAVE_DELIVERY_ATTEMPT="$attempt" WAVE_DELIVERY_WORKFLOW=local-gate node scripts/ci/delivery-event.ts queued local-gate); then echo "gate.sh: failed to record Windows queue event" >&2; fi
    if ! (cd "$lane" && WAVE_DELIVERY_TICKET="$ticket" WAVE_DELIVERY_IDENTITY="$branch" WAVE_DELIVERY_CANDIDATE="$candidate" WAVE_DELIVERY_COMMIT="$candidate" WAVE_DELIVERY_BASE="$pinned_base" WAVE_DELIVERY_ATTEMPT="$attempt" WAVE_DELIVERY_WORKFLOW=local-gate node scripts/ci/delivery-event.ts started local-gate); then echo "gate.sh: failed to record Windows start event" >&2; fi
  fi
  # WSL checks origin's copy and Windows the lane's, so both must be the same commit.
  git -C "$lane" fetch -q origin "$branch" 2>/dev/null || true
  git -C "$lane" fetch -q origin main 2>/dev/null ||
    die "couldn't update origin/main in $lane; no Windows checks ran" 4
  [ -z "$(git -C "$lane" status --porcelain --untracked-files=no)" ] &&
    [ "$(git -C "$lane" rev-parse HEAD)" = "$(git -C "$lane" rev-parse -q --verify "origin/$branch")" ] ||
    die "$lane must be clean and pushed (HEAD = origin/$branch) so both sides check one commit" 64

  # A forced rerun that fails must not leave an earlier pass available to the pre-merge check.
  local proof_dir proof_file
  proof_dir="$(git -C "$lane" rev-parse --path-format=absolute --git-common-dir)/wave-gate-proofs/local-merge"
  proof_file="$proof_dir/${branch//\//_}.json"
  rm -f "$proof_file"

  out="$(mktemp)"
  local checked_base checked_tree merged_tree
  candidate="$(git -C "$lane" rev-parse HEAD)"
  WAVE_DELIVERY_CANDIDATE="$candidate" WAVE_DELIVERY_BASE="$(git -C "$lane" rev-parse origin/main)" \
    WAVE_DELIVERY_TICKET="$ticket" WAVE_DELIVERY_IDENTITY="$branch" WAVE_DELIVERY_ATTEMPT="$attempt" \
    export WAVE_DELIVERY_CANDIDATE WAVE_DELIVERY_BASE WAVE_DELIVERY_IDENTITY WAVE_DELIVERY_ATTEMPT
  pinned_base="$(git -C "$lane" rev-parse origin/main)"
  export WAVE_DELIVERY_BASE="$pinned_base" WAVE_DELIVERY_COMMIT="$candidate"
  trap 'finish_gate "$?"' EXIT
  in_wsl run "$branch" "$candidate" "$again" "$delivery_store" "$pinned_base" "$ticket" >"$out" || linux=$?
  grep -v '^skip ' "$out" || true
  if [ "$linux" -ne 0 ] && [ "$linux" -ne 1 ]; then
    rm -f "$out"
    [ "$linux" -eq 2 ] && exit 2
    [ "$linux" -eq 4 ] && exit 4
    [ "$linux" -eq 3 ] || echo "gate.sh: the WSL side stopped with exit $linux" >&2
    exit 1
  fi
  checked_base="$(sed -n 's/^base //p' "$out")"
  checked_tree="$(sed -n 's/^tree //p' "$out")"
  failed="$linux"
  skips="$(grep '^skip ' "$out" || true)"
  rm -f "$out"

  git -C "$lane" fetch -q origin main "$branch" &&
    [ "$checked_base" = "$(git -C "$lane" rev-parse origin/main)" ] &&
    [ "$candidate" = "$(git -C "$lane" rev-parse "origin/$branch")" ] &&
    [ "$candidate" = "$(git -C "$lane" rev-parse HEAD)" ] ||
    die "candidate or main changed during Linux checks; gate the current tip" 4

  # Windows runs against the same candidate + pinned main tree that WSL just checked. Keep the
  # merge uncommitted in the lane and always abort it after the Windows leg.
  git -C "$lane" merge --no-commit --no-ff origin/main >/dev/null 2>&1 || {
    local files
    files="$(git -C "$lane" diff --name-only --diff-filter=U | paste -sd' ' -)"
    git -C "$lane" merge --abort >/dev/null 2>&1 || true
    echo "FAIL  merge    $branch conflicts with origin/main in: ${files:-?}"
    exit 2
  }
  merged_tree="$(git -C "$lane" write-tree)"
  if [ -z "$checked_tree" ] || [ "$merged_tree" != "$checked_tree" ]; then
    git -C "$lane" merge --abort >/dev/null 2>&1 || true
    die "Windows merged tree $merged_tree differs from Linux merged tree ${checked_tree:-missing}" 4
  fi
  # Install from the merged lockfile before running Windows checks. A lockfile changed on either
  # side must never leave the Windows leg using dependencies from the unmerged candidate.
  if ! (cd "$lane" && pnpm install --frozen-lockfile); then
    echo "FAIL  windows  pnpm install --frozen-lockfile on the merged tree"
    failed=1
  fi

  # Windows runs CI's Windows legs and each job WSL skipped that it can run (the Android SDK's,
  # which WSL lacks), not what WSL already checked. A job only a release run has the input for
  # (android-apk's built APK) is skipped by design; any other job neither side ran fails.
  local systems wanted=() by_design="" shown=""
  while read -r job systems; do
    [ -n "$job" ] || continue
    reason="$(awk -v job="$job" '$2 == job { $1 = $2 = ""; sub(/^ +/, ""); print; exit }' \
      <<<"$skips")"
    if [[ "$reason" == *"only release runs"* ]]; then
      by_design="$by_design $job"
    elif [ -z "$reason" ] && [[ " $windows_shown " == *" $job "* ]]; then
      shown="$shown $job"
    elif [[ " $windows_legs " == *" $job "* ]] || [ -n "$reason" ]; then
      if [[ " $systems " == *" windows "* ]]; then
        wanted+=("$job")
      else
        printf "FAIL  %s  skipped on Linux %s; Windows can't run it\n" "$job" "$reason"
        failed=1
      fi
    fi
  done < <(cd "$lane" && bash scripts/ci/check.sh --list | tr -d '\r')

  # Gradle and check.sh find the SDK by ANDROID_HOME; unset, Android Studio's default place.
  if [ -z "${ANDROID_HOME:-}${ANDROID_SDK_ROOT:-}" ] && [ -n "${LOCALAPPDATA:-}" ] &&
    [ -d "$(cygpath -u "$LOCALAPPDATA")/Android/Sdk" ]; then
    ANDROID_HOME="$(cygpath -m "$LOCALAPPDATA")/Android/Sdk"
    export ANDROID_HOME
  fi
  # The desktop builds with the JDK and Rust toolchain desktop.yml's Windows runner has
  # (scripts/gate.sh setup-windows).
  if [ -e "$(windows_tools)/jdk-21/bin/java.exe" ]; then
    JAVA_HOME="$(windows_path "$(windows_tools)/jdk-21")"
    export JAVA_HOME
  fi
  if rustup toolchain list 2>/dev/null | grep -q "^$msvc"; then export RUSTUP_TOOLCHAIN="$msvc"; fi
  # The runner has CMake on PATH (the opus crate's build calls it); here it comes with the SDK.
  local cmake_bin
  if ! command -v cmake >/dev/null; then
    for cmake_bin in /c/tools/cmake-*/bin "${ANDROID_HOME:-/nonexistent}"/cmake/*/bin; do
      [ -x "$cmake_bin/cmake.exe" ] && PATH="$(cygpath -u "$cmake_bin"):$PATH" && break
    done
  fi
  if [ "${#wanted[@]}" -gt 0 ]; then
    # This lane's own logs; another gate in the same lane writes beside them.
    local base
    base="$(git -C "$lane" rev-parse --absolute-git-dir)/wave-gate"
    mkdir -p "$base"
    find "$base" -mindepth 1 -maxdepth 1 -mmin +60 -exec rm -rf {} + 2>/dev/null || true
    logs="$base/$$"
    rm -rf "$logs"
    mkdir -p "$logs"
    (cd "$lane" && CI=true WAVE_GATE_AGAIN="$again" \
      WAVE_GATE_PROOFS="$(git rev-parse --path-format=absolute --git-common-dir)/wave-gate-proofs" \
      bash scripts/ci/check.sh "${wanted[@]}" --full) \
      >"$logs/windows.log" 2>&1 || status=$?
    out="$(report windows "$logs/windows.log" "$status" "$logs" "${wanted[*]} --full")" || true
    grep -v '^skip ' <<<"$out" || true
    if grep -q '^FAIL' <<<"$out"; then failed=1; fi
  fi
  for job in $by_design; do
    printf 'skip  %-7s  %s  by design: only release runs have what it checks\n' linux "$job"
  done

  git -C "$lane" fetch -q origin main "$branch" &&
    [ "$checked_base" = "$(git -C "$lane" rev-parse origin/main)" ] &&
    [ "$candidate" = "$(git -C "$lane" rev-parse "origin/$branch")" ] &&
    [ "$candidate" = "$(git -C "$lane" rev-parse HEAD)" ] ||
    die "candidate or main changed during Windows checks; gate the current tip" 4
  for job in $shown; do
    printf "skip  %-7s  %s  by design: it opens windows and plays sound; CI's runner checks it\n" \
      windows "$job"
  done

  if [ "$failed" = 0 ]; then echo "gate.sh: $branch passed"; else echo "gate.sh: $branch failed"; fi
  if [ "$failed" = 0 ]; then
    mkdir -p "$proof_dir"
    node -e 'const [branch,candidate,base,tree,path]=process.argv.slice(1); require("node:fs").writeFileSync(path, JSON.stringify({version:1,branch,candidate,base,tree,passed:true})+"\n")' \
      "$branch" "$candidate" "$checked_base" "$checked_tree" "$proof_file"
    echo "gate.sh: local passing proof saved at $proof_file"
  fi
  # The EXIT trap aborts the staged merge on success, a failed check, or a moved ref.
  exit "$failed"
}

main() {
  case "${1:-}" in
    --in-wsl)
      case "${2:-}" in
        run) in_wsl_run "$3" "$4" "${5:-}" "${6:-}" "${7:-}" "${8:-}" ;;
        setup) in_wsl_setup "$3" ;;
        *) die "unknown WSL step ${2:-}" 64 ;;
      esac
      ;;
    setup) windows_setup ;;
    setup-windows) windows_setup_tools || exit 1 ;;
    "" | -h | --help | -*) sed -n '3,11p' "$self" >&2 && exit 64 ;;
    *)
      case "${2:-}" in "" | --again) ;; *) die "unknown option $2" 64 ;; esac
      windows_gate "$1" "${2:-}"
      ;;
  esac
}

self="${BASH_SOURCE[0]:-}"
main "$@" </dev/null
