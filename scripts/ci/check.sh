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
  git fetch --quiet --no-tags origin main 2> /dev/null || true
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
    # A full local run (the gate's) runs the shards of ci.yml's tests matrix one after another,
    # so each file shares its CPUs, and meets its time ceiling, as in CI. Every shard runs. This
    # machine is shared with other work, so its times wobble around a runner's: the ceilings get a
    # wider margin here (×6, not ×4), and a shard that fails runs once more. A real failure fails
    # both times; one that passes the second time is named as load-sensitive in the log.
    local n count=5 failed=0
    for ((n = 1; n <= count; n++)); do
      (step "Test $n/$count" node scripts/ci/run-tests.ts "${args[@]}" --shard "$n/$count" \
        --time-margin 6) ||
        (step "Test $n/$count, again" node scripts/ci/run-tests.ts "${args[@]}" \
          --shard "$n/$count" --time-margin 6) || failed=1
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

# The local gate alone supplies a proof directory. Keep Desktop's build and smoke run
# together: smoke consumes this same run's build. Never reuse a partial group.
declare -A reused proofs
passed=" "
gate_head=""
desktop_manifest_matches() {
  # Only the release packager reads the phone version. Keep invalidating on any
  # other manifest edit, even when the release also changed the version.
  local manifest=apps/mobile/package.json
  git diff --quiet --no-ext-diff "$1" "$gate_head" -- "$manifest" && return 0
  git show "$1:$manifest" | node --input-type=module -e '
    import { readFileSync } from "node:fs";
    import { versionOnly, APP_PACKAGE } from "./scripts/ci/changes.ts";
    if (!versionOnly({previous: readFileSync(0, "utf8"), current: readFileSync(APP_PACKAGE, "utf8")})) process.exit(1);'
}

gate_group() {
  local group="$1" members="$2" job previous file
  shift 2
  for job in $members; do
    [[ " ${selected[*]} " == *" $job "* ]] || return 0
  done
  file="$WAVE_GATE_PROOFS/$os-$group"
  # Exclusions are the *only* paths the group cannot read. Compare entire trees, including
  # whatever main contributed to the merge. A missing object or any diff error means run.
  if [ "${WAVE_GATE_AGAIN:-}" != --again ] && [ -f "$file" ] &&
    [ -n "$(find "$file" -mmin -120)" ] && read -r previous <"$file" &&
    [[ "$previous" =~ ^[0-9a-f]{40}$ ]] &&
    git diff --quiet --no-ext-diff --ignore-submodules=none "$previous" "$gate_head" -- . "$@" &&
    { [ "$group" != desktop ] || desktop_manifest_matches "$previous"; }; then
    for job in $members; do reused[$job]="$previous"; done
  else
    rm -f "$file"
    proofs[$file]="$members"
  fi
}

if $full && ! $dry_run && ! $in_ci && [ -n "${WAVE_GATE_PROOFS:-}" ] &&
  gate_head="$(git rev-parse --verify HEAD)" && mkdir -p "$WAVE_GATE_PROOFS"; then
  desktop="desktop-checks desktop-build"
  if [ "$os" = linux ]; then desktop+=" desktop-app"; fi
  # Desktop uses the phone's icon and PO token page. Don't exclude all of mobile.
  gate_group desktop "$desktop" ':(exclude)apps/mobile/src/' \
    ':(exclude)apps/mobile/package.json' \
    ':(exclude,glob)apps/mobile/modules/*/android/src/main/java/**/*.kt' \
    ':(exclude,glob)apps/mobile/modules/*/android/src/test/**' \
    ':(exclude,glob)apps/mobile/modules/*/android/build.gradle'
  # The Desktop side never supplies the phone's prebuild, bundle or canvas.
  if [ "$os" = linux ]; then
    gate_group phone "canvas native-tests android-bundle" \
      ':(exclude)apps/desktop/src/' ':(exclude)apps/desktop/native/' ':(exclude)apps/desktop/e2e/'
  fi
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
    continue
  fi
  echo "== $job"
  start=$SECONDS
  (
    export CI_CHECK_JOB="$job"
    "job_${job//-/_}"
  ) 2>&1 | tee "$logs/$job.log"
  if [ "${PIPESTATUS[0]}" -eq 0 ]; then
    echo "check.sh: $job passed"
    passed+="$job "
  else
    echo "check.sh: $job failed"
    echo "$job took $((SECONDS - start)) s; its log: $logs/$job.log" >&2
    failed=1
  fi
done
for file in "${!proofs[@]}"; do
  for job in ${proofs[$file]}; do
    [[ "$passed" == *" $job "* ]] || continue 2
  done
  # A stopped run leaves no evidence, and reuse never extends the original lifetime.
  printf '%s\n' "$gate_head" >"$file.$$" && mv "$file.$$" "$file"
done
exit "$failed"
