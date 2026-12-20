#!/usr/bin/env bash
# Watches a PR run's jobs (scripts/ci/early-reports.ts reads them) and, each time another check
# fails while others still run, posts new failure reports with post-reports.sh, so a
# failure is reported when it happens rather than when the slowest check ends. It cancels
# nothing, and it stops once the checks are done: the Report job posts the final reports.
#   scripts/ci/early-reports.sh ["<own job name>"]
# Env: GH_TOKEN (reads the run's jobs and artifacts, writes PR comments), GITHUB_REPOSITORY,
# GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, PR_NUMBER, RUNNER_TEMP, EARLY_REPORTS_INTERVAL (seconds
# between looks, default 15).
set -euo pipefail

own="${1:-Early reports}"
interval="${EARLY_REPORTS_INTERVAL:-15}"
here="$(dirname "$0")"
repo="${GITHUB_REPOSITORY:?}"
jobs_url="repos/$repo/actions/runs/${GITHUB_RUN_ID:?}/attempts/${GITHUB_RUN_ATTEMPT:-1}/jobs?per_page=100"
work="${RUNNER_TEMP:-/tmp}/early-reports"
posted=0

while :; do
  # The API can fail for a moment; the job's timeout bounds the wait.
  if jobs="$(gh api "$jobs_url")" && verdict="$(printf '%s' "$jobs" | node "$here/early-reports.ts" "$own")"; then
    state="${verdict% *}"
    failed="${verdict#* }"
    [ "$state" = "done" ] && exit 0
    if [ "$failed" -gt "$posted" ]; then
      # Each finished job's ci-report-* artifact holds its comment; leave successes to Report.
      rm -rf "$work/artifacts"
      mkdir -p "$work/artifacts" "$work/reports" "$work/sent"
      if gh run download "$GITHUB_RUN_ID" -R "$repo" -p 'ci-report-*' -D "$work/artifacts"; then
        shopt -s nullglob
        for report in "$work"/artifacts/*.md "$work"/artifacts/*/*.md; do
          [ -f "$work/sent/${report##*/}" ] && continue
          if sed -n '2p' "$report" | grep -q ' failed$'; then cp "$report" "$work/reports/"; fi
        done
        if "$here/post-reports.sh" "$work/reports"; then
          for report in "$work"/reports/*.md; do mv "$report" "$work/sent/"; done
          sent=("$work"/sent/*.md)
          posted="${#sent[@]}"
        fi
      fi
    fi
  fi
  sleep "$interval"
done
