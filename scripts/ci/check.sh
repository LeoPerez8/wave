#!/usr/bin/env bash
# Every check CI runs, by job. The workflows set up (checkout, caches, toolchains, install) and
# run a job through this script, so a local run checks what CI checks (docs/spec.md, Build and CI).
#   scripts/ci/check.sh <job>... | all  [--full] [--dry-run]
#   scripts/ci/check.sh --list    each job, the systems it runs on, and whether it needs the SDK
# A run narrows as a PR run does: in CI against BASE_REF (set on PRs), locally against
# origin/main. --full turns that off and checks what a push to main checks. `all` runs every job
# this system can and names the ones it skips. A job stops at its first failed step, as in CI, so
# the report names that step; the next job still runs, and the exit is 1 when any failed.
# --dry-run prints each step as "- <name>: <command>" instead of running it.
# Env: SHARD (tests, "<n>/<total>"), BASE_SHA (React Doctor's PR base), FALLOW_BASE (Fallow's
# base in CI; empty there skips its gate), IS_RELEASE and GITHUB_REF_NAME (the release tag),
# APK_BUILD and BUILT_APK (android-apk), CHECK_OS (linux or windows: what this system counts as).
set -uo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
cd "$here/../.."
delivery_event() {
  WAVE_DELIVERY_IDENTITY="$CHECK_OS:$job:${WAVE_DELIVERY_CANDIDATE:-unknown}" \
    WAVE_DELIVERY_CANDIDATE="${WAVE_DELIVERY_CANDIDATE:-}" \
    WAVE_DELIVERY_BASE="${WAVE_DELIVERY_BASE:-}" \
    WAVE_DELIVERY_ATTEMPT="${WAVE_DELIVERY_ATTEMPT:-1}" \
    WAVE_DELIVERY_WORKFLOW="local-gate:$CHECK_OS" \
    node "$here/delivery-event.ts" "$1" "$2" "${WAVE_DELIVERY_SCOPE:-}" || {
      echo "check.sh: failed to record $1 for $job" >&2
    }
    return 0
}
# No check plays on a speaker (#1927): the desktop audio engine keeps time without an output
# device, as on CI's runners, which have none, and the app mutes Chromium.
export WAVE_SILENT_AUDIO=1

# Each job, the systems it runs on, and android-sdk when it needs the Android SDK. desktop-app
# runs on what desktop-build built.
JOBS="secret-scan     linux           -
static          linux windows   -
tests           linux windows   -
canvas          linux windows   -
react-doctor    linux windows   -
native-tests    linux windows   android-sdk
android-bundle  linux           -
android-apk     linux           android-sdk
desktop-checks  linux windows   -
desktop-build   linux windows   -
desktop-app     linux windows   -"

usage() {
  sed -n 4,5p "$0" >&2
  exit 2
}

full=false
dry_run=false
jobs=()
for arg in "$@"; do
  case "$arg" in
    --full) full=true ;;
    --dry-run) dry_run=true ;;
    --list)
      echo "$JOBS"
      exit 0
      ;;
    -*) usage ;;
    *) jobs+=("$arg") ;;
  esac
done
[ "${#jobs[@]}" -gt 0 ] || usage

os="${CHECK_OS:-}"
if [ -z "$os" ]; then
  case "$(uname -s)" in
    Linux) os=linux ;;
    MINGW* | MSYS* | CYGWIN*) os=windows ;;
    *) os=other ;;
  esac
fi
CHECK_OS="$os"
export CHECK_OS
in_ci=false
[ "${GITHUB_ACTIONS:-}" != true ] || in_ci=true
base_ref="${BASE_REF:-}"
if $full; then
  base_ref=""
elif [ -z "$base_ref" ] && ! $in_ci; then
  base_ref=main
fi
export RUNNER_TEMP="${RUNNER_TEMP:-$(mktemp -d)}"
temp="$RUNNER_TEMP"
# step.sh times each step for the report's table (scripts/ci/report.sh).
if $in_ci; then export CI_STEP_TIMES="$temp/ci-step-times.tsv"; fi

# The table, read once: each job's systems and need, and the jobs in order.
declare -A job_systems job_needs
job_names=()
while read -r name a b c; do
  job_names+=("$name")
  if [ -n "$c" ]; then job_systems[$name]="$a $b" job_needs[$name]="$c"; else job_systems[$name]="$a" job_needs[$name]="$b"; fi
done <<< "$JOBS"
field() { if [ "$2" = 2 ]; then echo "${job_systems[$1]:-}"; else echo "${job_needs[$1]:-}"; fi; }
# Why this system can't run a job, or nothing when it can.
system_lacks() {
  case " $(field "$1" 2) " in
    *" $os "*) ;;
    " linux ") echo "needs Linux" ;;
    *) echo "needs Linux or Windows" ;;
  esac
}
sdk_lacks() {
  local sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
  if [ "$(field "$1" 3)" = android-sdk ] && { [ -z "$sdk" ] || [ ! -d "$sdk" ]; }; then
    echo "needs the Android SDK"
  fi
}

# step <name> <command...>: one step through step.sh. A failed step ends its job.
step() {
  local name="$1"
  shift
  if $dry_run; then
    echo "- $name: $*"
    [ "$name" != "${CHECK_DRY_RUN_FAIL:-}" ] || exit 1
    return 0
  fi
  "$here/step.sh" "$name" "$@" || exit
}

# Where the branch left main, for the gates that count what a change added. On main itself, the
# commit before, as a push run compares with.
local_base() {
  if $dry_run; then
    echo "<where HEAD left origin/main>"
    return
  fi
  # The gate already fetched the exact base before merging. Keep that ref stable throughout.
  if [ -z "$gate_proofs" ]; then git fetch --quiet --no-tags origin main 2> /dev/null || true; fi
  local base
  base="$(git merge-base origin/main HEAD 2> /dev/null || git rev-parse HEAD^)"
  [ "$base" != "$(git rev-parse HEAD)" ] || base="$(git rev-parse HEAD^)"
  echo "$base"
}

# Helpers a step runs; step.sh is another process, so they're exported.
prebuild() (cd apps/mobile && EXPO_NO_GIT_STATUS=1 pnpm exec expo prebuild --platform android --no-install)
gradle_in() (
  cd "$1" && shift && ./gradlew "$@" --no-daemon --console=plain
)
fallow_regressions() {
  git rev-parse --verify --quiet "$1^{commit}" > /dev/null || {
    echo "Fallow's base $1 isn't in this clone." >&2
    return 1
  }
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
    pnpm --silent fallow:check --base "$1" --format github-summary | tee -a "$GITHUB_STEP_SUMMARY"
  else
    pnpm --silent fallow:check --base "$1"
  fi
}
# Room creates WorkManager's database reflectively before JS starts: check the minified APK,
# which a debug build or a unit test misses.
work_manager() {
  local sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}" dexdump dex="${RUNNER_TEMP:-/tmp}/dex.xml"
  dexdump="$(find "$sdk/build-tools" -name dexdump -type f | sort -V | tail -n 1)"
  [ -n "$dexdump" ] && "$dexdump" -l xml "${1:?BUILT_APK names the APK to check}" > "$dex" &&
    node scripts/ci/work-database.ts "$dex"
}
export -f prebuild gradle_in fallow_regressions work_manager

job_secret_scan() {
  # In CI the scan reads its range from the run (scripts/ci/secret-scan.sh); locally it scans
  # the branch's commits.
  local range=()
  $in_ci || range=("$(local_base)..HEAD")
  step "Scan for secrets" scripts/ci/secret-scan.sh "${range[@]}"
}

# Typecheck, lint, format, the repo's own rules and Fallow's new findings.
job_static() {
  if [ "${IS_RELEASE:-}" = true ]; then
    step "Check release tag" scripts/ci/check-release-tag.sh "${GITHUB_REF_NAME:-}"
  fi
  # Narrowed, by the rule in scripts/ci/changes.ts: the packages the change touched and their
  # dependents, or all of them.
  local filter="" picked="$temp/packages-filter.txt"
  if [ -n "$base_ref" ]; then
    : > "$picked"
    GITHUB_OUTPUT="$picked" BASE_REF="$base_ref" step "Pick the packages to check" scripts/ci/affected-packages.sh
    filter="$(sed -n 's/^filter=//p' "$picked" | tail -n 1)"
  fi
  PACKAGES_FILTER="$filter" step "Typecheck" scripts/ci/packages.sh typecheck
  step "Lint" pnpm lint
  step "Format check" pnpm fmt:check
  step "Action pins" node scripts/ci/action-pins.ts
  step "Untrusted code" node scripts/ci/untrusted-code.ts
  # The full report fails only on config and parse errors; the gate fails on findings new since
  # the base: a PR's base, the commit before a push to main, or locally where the branch left main.
  step "Fallow full diagnostic" pnpm --silent fallow --format json --output-file "$temp/fallow-full.json"
  local base="${FALLOW_BASE:-}"
  [ -n "$base" ] || $in_ci || base="$(local_base)"
  if [ -n "$base" ]; then
    step "Fallow regressions" fallow_regressions "$base"
  else
    echo "No base to count Fallow's new findings from (a tag or a promotion): its gate ran on main."
  fi
}

# Every package's node:test suites (scripts/ci/run-tests.ts), narrowed to what the change reaches.
job_tests() {
  local args=()
  if [ -n "$base_ref" ]; then
    if ! $dry_run && ! git fetch --quiet --no-tags origin "+refs/heads/$base_ref:refs/remotes/origin/$base_ref" && $in_ci; then
      exit 1
    fi
    args+=(--affected "origin/$base_ref")
  fi
  if [ -n "${SHARD:-}" ]; then
    step "Test" node scripts/ci/run-tests.ts "${args[@]}" --shard "$SHARD"
  elif $full && ! $in_ci; then
    # The local runner retries only files over their duration ceiling, once in isolation.
    # Its exit status is final for this attempt, including any functional failure.
    local n count=5 failed=0 margin=6 proof_dir="" saved_times="$temp/test-shard-proofs"
    local -A cached_shards=()
    $gate_cache && proof_dir="$gate_proofs"
    if [ -n "$proof_dir" ] && [ "$gate_again" = --again ]; then
      rm -f "$proof_dir/$os-tests-"*"-of-$count.json" || exit 1
    elif [ -n "$proof_dir" ]; then
      node "$here/gate-reuse.ts" test-shards read-all "$proof_dir" "$count" "$margin" \
        >"$saved_times" 2>/dev/null || :
      while read -r n saved; do [ -z "$n" ] || cached_shards[$n]="$saved"; done <"$saved_times"
    fi
    for ((n = 1; n <= count; n++)); do
      if [ -n "${cached_shards[$n]:-}" ]; then
        echo "check.sh: tests-$n reused ${cached_shards[$n]}"
        continue
      fi
      if [ -n "$proof_dir" ]; then rm -f "$proof_dir/$os-tests-$n-of-$count.json" || exit 1; fi
      if (step "Test $n/$count" node scripts/ci/run-tests.ts "${args[@]}" --shard "$n/$count" \
        --time-margin "$margin" --retry-slow-files); then
        [ -z "$proof_dir" ] || echo "check.sh: tests-$n passed"
        if [ -n "$proof_dir" ]; then
          node "$here/gate-reuse.ts" test-shard write "$proof_dir/$os-tests-$n-of-$count.json" "$n/$count" "$margin" || true
        fi
      else
        [ -z "$proof_dir" ] || echo "check.sh: tests-$n failed"
        failed=1
      fi
    done
    [ "$failed" = 0 ] || exit 1
  else
    step "Test" node scripts/ci/run-tests.ts "${args[@]}"
  fi
}

# Needs Chromium's headless shell: pnpm --filter @wave/mobile exec playwright install --only-shell chromium.
job_canvas() {
  step "Export the canvas" pnpm --filter @wave/mobile canvas:export
  step "Test canvas smoke failures" pnpm --filter @wave/mobile canvas:smoke:test
  step "Smoke every canvas scenario" pnpm --filter @wave/mobile canvas:smoke
}

# Scanner failures fail the full diagnostics; new React errors fail a narrowed run.
job_react_doctor() {
  step "React Doctor report tests" pnpm test:react-doctor
  step "React Doctor full diagnostics" pnpm react-doctor
  local base="${BASE_SHA:-}"
  if $full; then
    base=""
  elif [ -z "$base" ] && ! $in_ci; then
    base="$(local_base)"
  fi
  [ -z "$base" ] || step "React Doctor regressions" pnpm react-doctor:check --base "$base"
}

# The shared Kotlin, with no Android dependency, and the JVM tests of the local native modules.
# A run that builds no APK (a PR's, or a local one) compiles the app's native code here, in the
# debug variant, which needs no JS bundle and no signing key.
job_native_tests() {
  step "Shared Kotlin" gradle_in packages/kotlin-shared build
  step "Prebuild" prebuild
  # AGP 9 only creates unit-test tasks for the tested build type (debug) in libraries.
  step "Native unit tests" gradle_in apps/mobile/android :wave-native:testDebugUnitTest :wave-glass:testDebugUnitTest
  case "${GITHUB_EVENT_NAME:-}" in
    push | workflow_dispatch) ;;
    *) step "Compile the app's native code" gradle_in apps/mobile/android :app:compileDebugJavaWithJavac ;;
  esac
}

# The release bundle, Expo and Hermes, as the Android APK job builds it (scripts/ci/bundle.sh).
job_android_bundle() {
  step "Prebuild" prebuild
  WAVE_CI_BUNDLE_MANIFEST="${WAVE_CI_BUNDLE_MANIFEST:-$temp/wave-ci-bundle.json}" step "Bundle JavaScript" scripts/ci/bundle.sh
}

# A built APK, unsigned (BUILT_APK). Only a full build has its own dex and ART profile to check:
# a repack keeps the kept build's.
job_android_apk() {
  step "Check WorkManager's startup constructor" work_manager "${BUILT_APK:-}"
  if [ "${APK_BUILD:-}" = full ]; then
    step "ART profile check" node scripts/perf/perf.ts profile check-apk apps/mobile/android/app/build/outputs/apk/release/app-release.apk --mapping apps/mobile/android/app/build/outputs/mapping/release/mapping.txt
  fi
}

# The desktop app's typecheck, unit tests, lint and audio engine (decoding and seeking against
# PCM golden files, and playback with no output device).
job_desktop_checks() {
  step "Typecheck" pnpm --filter @wave/desktop typecheck
  step "Test" pnpm --filter @wave/desktop test
  step "Lint" pnpm --filter @wave/desktop lint
  step "Audio engine tests" cargo test --locked --manifest-path apps/desktop/native/Cargo.toml
}

# The audio addon and the JVM side by side: cargo keeps the cores busy while Gradle and jlink
# mostly wait. The JVM's output follows the addon's, and a failure reports the build that failed.
job_desktop_build() {
  local jvm_log="$temp/build-jvm.log" jvm="" native_status=0 jvm_status=0
  if ! $dry_run; then
    pnpm --filter @wave/desktop build:jvm > "$jvm_log" 2>&1 &
    jvm=$!
  fi
  (step "Build the audio addon" pnpm --filter @wave/desktop build:native) || native_status=$?
  [ -z "$jvm" ] || wait "$jvm" || jvm_status=$?
  if [ "$native_status" -ne 0 ]; then
    cat "$jvm_log"
    exit "$native_status"
  fi
  step "Build the JVM" bash -c 'cat "$1"; exit "$2"' _ "$jvm_log" "$jvm_status"
}

# The smoke test and the performance run, on a virtual display on Linux. Only Linux has MPRIS,
# which needs a session bus: playerctl drives Wave there.
job_desktop_app() {
  local display=()
  [ "$os" != linux ] || display=(xvfb-run -a)
  step "Smoke test" "${display[@]}" pnpm --filter @wave/desktop test:e2e
  if [ "$os" = linux ]; then
    step "System media controls" env WAVE_PLAYERCTL=1 dbus-run-session -- xvfb-run -a pnpm --filter @wave/desktop exec playwright test e2e/system.spec.ts
  fi
  # One window, no retries, real native services.
  step "Performance" "${display[@]}" pnpm --filter @wave/desktop test:perf
}

# Each job ends with one line the gate (scripts/gate.sh) splits the log at:
# "check.sh: <job> passed", "check.sh: <job> failed" or "check.sh: <job> skipped (<reason>)".
selected=()
if [ "${jobs[*]}" = all ]; then
  selected=("${job_names[@]}")
else
  for job in "${jobs[@]}"; do
    [ -n "$(field "$job" 3)" ] || usage
    why="$(system_lacks "$job")"
    if [ -n "$why" ]; then
      echo "$job $why." >&2
      exit 2
    fi
  done
  selected=("${jobs[@]}")
fi

# The local gate alone supplies proofs. Desktop's build and smoke stay coupled because smoke uses
# the build outputs; the proof includes a digest of those outputs. Other successful jobs stand on
# their own, and test shards keep separate proofs.
declare -A reused proofs paired
passed=" "
gate_head=""
gate_proofs="${WAVE_GATE_PROOFS:-}"
gate_again="${WAVE_GATE_AGAIN:-}"
gate_cache=false
gate_group() {
  local group="$1" members="$2" job saved file unit
  local outputs=()
  for job in $members; do
    [[ " ${selected[*]} " == *" $job "* ]] || return 0
  done
  for job in $members; do paired[$job]=1; done
  file="$gate_proofs/$os-group-$group.json"
  unit="group:$group:$members"
  if [ "$group" = desktop ]; then
    outputs=(apps/desktop/native/wave-audio.node apps/desktop/native/wave-media.node \
      apps/desktop/jvm/wave-kotlin.jar apps/desktop/jvm/runtime)
  fi
  saved=""
  if [ "$gate_again" != --again ]; then
    saved="$(node "$here/gate-reuse.ts" unit read "$file" "$unit" "${outputs[@]}" 2>/dev/null || true)"
  fi
  if [[ "$saved" == reused\ * ]]; then
    for job in $members; do reused[$job]="${saved#reused }"; done
  else
    rm -f "$file" || exit 1
    proofs[$file]="$members"
  fi
}

if $full && ! $dry_run && ! $in_ci && [ -n "$gate_proofs" ] &&
  gate_head="$(git rev-parse --verify HEAD)" &&
  git rev-parse --verify --quiet 'origin/main^{commit}' > /dev/null &&
  mkdir -p "$gate_proofs"; then
  gate_cache=true
  if [ "$os" = linux ]; then gate_group desktop "desktop-build desktop-app"; fi
fi
unset WAVE_GATE_PROOFS WAVE_GATE_AGAIN

logs="$temp/check-logs"
mkdir -p "$logs"
failed=0
for job in "${selected[@]}"; do
  if [ "${jobs[*]}" = all ]; then
    why="$(system_lacks "$job")"
    # The gate (scripts/gate.sh) counts this reason as skipped by design.
    if [ -z "$why" ] && [ "$job" = android-apk ] && [ -z "${BUILT_APK:-}" ]; then
      why="only release runs build the APK it checks, in BUILT_APK"
    fi
    [ -n "$why" ] || why="$(sdk_lacks "$job")"
    if [ -n "$why" ]; then
      echo "check.sh: $job skipped ($why)"
      continue
    fi
  fi
  if [ -n "${reused[$job]:-}" ]; then
    echo "check.sh: $job reused ${reused[$job]}"
    delivery_event reused "local gate reused $CHECK_OS $job"
    continue
  fi
  unit_proof=""
  if $gate_cache && [ "$job" != tests ] && [ -z "${paired[$job]:-}" ]; then
    unit_proof="$gate_proofs/$os-unit-$job.json"
    saved=""
    if [ "$gate_again" != --again ]; then
      saved="$(node "$here/gate-reuse.ts" unit read "$unit_proof" "$job" 2>/dev/null || true)"
    fi
    if [[ "$saved" == reused\ * ]]; then
      echo "check.sh: $job reused ${saved#reused }"
      delivery_event reused "local gate reused $CHECK_OS $job"
      continue
    fi
    rm -f "$unit_proof" || exit 1
  fi
  echo "== $job"
  delivery_event started "local gate $CHECK_OS $job"
  start=$SECONDS
  (
    export CI_CHECK_JOB="$job"
    "job_${job//-/_}"
  ) 2>&1 | tee "$logs/$job.log"
  if [ "${PIPESTATUS[0]}" -eq 0 ]; then
    echo "check.sh: $job passed"
    WAVE_DELIVERY_OUTCOME=success delivery_event completed "local gate $CHECK_OS $job"
    passed+="$job "
    if [ -n "$unit_proof" ]; then
      node "$here/gate-reuse.ts" unit write "$unit_proof" "$job" || true
    fi
  else
    echo "check.sh: $job failed"
    WAVE_DELIVERY_OUTCOME=failure delivery_event completed "local gate $CHECK_OS $job"
    echo "$job took $((SECONDS - start)) s; its log: $logs/$job.log" >&2
    failed=1
  fi
done
for file in "${!proofs[@]}"; do
  for job in ${proofs[$file]}; do
    [[ "$passed" == *" $job "* ]] || continue 2
  done
  # Desktop smoke consumes these exact build outputs. The proof binds their complete contents.
  outputs=(apps/desktop/native/wave-audio.node apps/desktop/native/wave-media.node \
    apps/desktop/jvm/wave-kotlin.jar apps/desktop/jvm/runtime)
  unit="group:desktop:${proofs[$file]}"
  node "$here/gate-reuse.ts" unit write "$file" "$unit" "${outputs[@]}" 2>/dev/null || true
done
exit "$failed"
