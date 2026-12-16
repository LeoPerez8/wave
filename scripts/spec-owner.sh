#!/usr/bin/env bash
# Local handoff records shared by the checkout and its lanes. The harness supplies names and
# reports. Git can check their consistency and the commit, not who ran a process.
set -euo pipefail

die() { echo "spec-owner.sh: $*" >&2; exit 64; }
name() { [[ "$1" =~ ^[a-zA-Z0-9_./:@-]+$ ]] || die "Expected one agent or session ID."; }
branch() { git check-ref-format "refs/heads/$1" || die "Invalid branch: $1"; }

action="${1:-}"
integration="${2:-}"
branch "$integration"
common="$(git rev-parse --path-format=absolute --git-common-dir)"
file="$common/wave-spec-$(git hash-object --stdin <<<"$integration")"
# Git handles locking, quoting and atomic replaces. Never source a handoff record.
record() { git config --no-includes --file "$file" "$@"; }

case "$action" in
  non-spec)
    [ ! -e "$file" ] || die "$integration has a spec coordinator. Check its assignments."
    exit 0 ;;
  start)
    [ "$#" = 3 ] || die "start <integration> <coordinator>"
    name "$3"
    # A restart can use the same agent name. Keep the last reports visible, but only
    # confirmations in this run can be used for a merge.
    printf -v run '%(%s)T-%s-%s' -1 "$$" "$RANDOM"
    record run.coordinator "$3 $run" ;;
esac

current="$(record --get run.coordinator)" || die "Run scripts/spec-owner.sh start $integration <coordinator> first."
read -r lead run <<<"$current"
name "$lead"
[ -n "$run" ] || die "Missing coordinator run for $integration."
if [[ "$action" = start || "$action" = list ]]; then
  echo "Coordinator: $lead $run"
  record --get-regexp '^ticket\..*\.owner$' || [ "$?" = 1 ]
  exit 0
fi

ticket="${3:-}"
branch "$ticket"
key="ticket.$ticket.owner"
case "$action" in
  assign)
    [ "$#" = 4 ] || die "assign <integration> <ticket> <delegate>"
    name "$4"
    [ "$4" != "$lead" ] || die "Assign $ticket to a delegate other than $lead."
    record "$key" "$current $4 pending" ;;
  direct)
    [ "$#" = 4 ] && [[ "$4" =~ [^[:space:]] && "$4" != *$'\n'* ]] ||
      die "direct <integration> <ticket> '<explicit user instruction>'"
    record "$key" "$current $lead pending user:$4" ;;
  report|check)
    row="$(record --get "$key")" || die "Assign $ticket before merging."
    read -r coordinator assigned worker sha exception <<<"$row"
    name "$worker"
    [ "$coordinator $assigned" = "$current" ] && [[ "$worker" != "$lead" || "$exception" = user:?* ]] ||
      die "Reconfirm $ticket's assignment with $lead."
    if [ "$action" = report ]; then
      [ "$#" = 5 ] && [ "$4" = "$worker" ] && [[ "$5" =~ ^[0-9a-f]{40}$ ]] ||
        die "report $integration $ticket $worker <full commit SHA>"
      record "$key" "$current $worker $5${exception:+ $exception}"
    else
      [ "$sha" = "$4" ] || die "Need $worker's report for $ticket at $4."
    fi ;;
  *) die "Use start, list, assign, direct or report." ;;
esac
