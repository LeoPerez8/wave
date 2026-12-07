#!/usr/bin/env bash
# Runs one CI step, keeping its output so a failure can be reported on the PR.
#   scripts/ci/step.sh "<step name>" <command> [args...]
# With CI_STEP_TIMES set (scripts/ci/check.sh sets it in CI), it appends
# `<CI_CHECK_JOB>\t<step name>\t<seconds>\t<success|failure>` there for the report's step times.
set -uo pipefail

name="$1"
shift
dir="${RUNNER_TEMP:-/tmp}"

echo "$name" > "$dir/ci-step-name"
echo "::group::$name"
start=$SECONDS
"$@" 2>&1 | tee "$dir/ci-step.log"
status="${PIPESTATUS[0]}"
echo "::endgroup::"
if [ -n "${CI_STEP_TIMES:-}" ]; then
  outcome=success
  [ "$status" -eq 0 ] || outcome=failure
  printf '%s\t%s\t%s\t%s\n' "${CI_CHECK_JOB:-}" "$name" "$((SECONDS - start))" "$outcome" >> "$CI_STEP_TIMES"
fi
exit "$status"
