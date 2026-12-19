#!/usr/bin/env bash
# Watches a PR run's jobs until one fails or PR checks starts (scripts/ci/fail-fast.ts decides),
# then writes stop=true to $GITHUB_OUTPUT when a failed check should stop the rest of the run,
# or stop=false. The Fail fast job then posts the reports so far and cancels the run.
#   scripts/ci/fail-fast.sh ["<own job name>"]
# Env: GH_TOKEN (reads the run's jobs), GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT,
# FAIL_FAST_INTERVAL (seconds between looks, default 15).
set -euo pipefail

own="${1:-Fail fast}"
interval="${FAIL_FAST_INTERVAL:-15}"
here="$(dirname "$0")"
jobs_url="repos/${GITHUB_REPOSITORY:?}/actions/runs/${GITHUB_RUN_ID:?}/attempts/${GITHUB_RUN_ATTEMPT:-1}/jobs?per_page=100"

while :; do
  # The API can fail for a moment; the job's timeout bounds the wait.
  if jobs="$(gh api "$jobs_url")" && verdict="$(printf '%s' "$jobs" | node "$here/fail-fast.ts" "$own")"; then
    case "$verdict" in
      stop)
        echo "stop=true" >> "$GITHUB_OUTPUT"
        exit 0
        ;;
      done)
        echo "stop=false" >> "$GITHUB_OUTPUT"
        exit 0
        ;;
    esac
  fi
  sleep "$interval"
done
