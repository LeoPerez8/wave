#!/usr/bin/env bash
# Downloads the app logs a Wave account's phones uploaded (docs/spec.md, App log) and joins them
# into one file shaped like an Export Logs file: the newest upload's header, then every entry in
# time order. Runs on the owner's machine, with what's kept there: wrangler logged in to the
# Cloudflare account that holds the `wave-logs` bucket, and, to find an account by email, the sync
# database's Turso credentials (apps/sync/README.md, App logs).
#
#   scripts/fetch-logs.sh <email or account id> [days]   # days: 7 by default, today included
#
# Writes wave-log-<account id>-<UTC date>.txt in the current folder and prints its path.
# Reads only: it lists the bucket through Cloudflare's API with wrangler's own login, since
# `wrangler r2 object` can't list, and adds no route to the sync Worker.
set -euo pipefail

who="${1:-}"
days="${2:-7}"
if [ -z "$who" ] || ! [[ "$days" =~ ^[1-9][0-9]?$ ]]; then
  echo "usage: scripts/fetch-logs.sh <email or account id> [days 1-99]" >&2
  exit 64
fi

root="$(cd "$(dirname "$0")/.." && pwd)"
sync="$root/apps/sync"
wrangler="$sync/node_modules/.bin/wrangler"
[ -x "$wrangler" ] || { echo "Run pnpm install first (apps/sync has no wrangler)." >&2; exit 1; }

# A secret for the sync database: the shell's, else Windows' Credential Manager through the
# owner's helper (target wave-sync/<NAME>), never passed on a command line.
turso_secret() {
  local name="$1" value="${!1:-}"
  if [ -z "$value" ]; then
    local helper="${WAVE_CREDENTIAL_SCRIPT:-$HOME/.wave/credential.ps1}"
    if [ -f "$helper" ] && command -v powershell >/dev/null 2>&1; then
      value="$(powershell -NoProfile -NonInteractive -File "$helper" get "wave-sync/$name" 2>/dev/null || true)"
    fi
  fi
  printf '%s' "$value"
}

if [[ "$who" == *@* ]]; then
  url="$(turso_secret TURSO_DATABASE_URL)"
  [ -n "$url" ] || { echo "Set TURSO_DATABASE_URL (and TURSO_AUTH_TOKEN) to find an account by email." >&2; exit 1; }
  account="$(cd "$sync" && TURSO_DATABASE_URL="$url" TURSO_AUTH_TOKEN="$(turso_secret TURSO_AUTH_TOKEN)" \
    node scripts/account-id.ts "$who")"
else
  account="$who"
fi
[[ "$account" =~ ^[0-9A-Za-z-]{1,64}$ ]] || { echo "That isn't an account id." >&2; exit 1; }

token="$(cd "$sync" && "$wrangler" auth token 2>/dev/null | tail -n 1 | tr -d '\r')"
[ -n "$token" ] || { echo "wrangler isn't logged in: run wrangler login." >&2; exit 1; }
api="https://api.cloudflare.com/client/v4"
ask() { curl -fsS -H "Authorization: Bearer $token" "$@"; }
cf_account="${CLOUDFLARE_ACCOUNT_ID:-$(ask "$api/accounts" | node -e '
  let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => console.log(JSON.parse(s).result[0].id));')}"
bucket="$api/accounts/$cf_account/r2/buckets/wave-logs/objects"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# Every key under logs/<account>/<date>/ for the days asked, a page at a time.
: > "$work/keys"
for ((i = days - 1; i >= 0; i--)); do
  day="$(date -u -d "-$i day" +%F)"
  cursor=""
  while :; do
    page="$(ask -G "$bucket" --data-urlencode "prefix=logs/$account/$day/" \
      --data-urlencode "per_page=1000" ${cursor:+--data-urlencode "cursor=$cursor"})"
    printf '%s' "$page" | node -e '
      let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
        const page = JSON.parse(s);
        if (!page.success) { console.error("Cloudflare refused the listing"); process.exit(1); }
        for (const object of page.result) console.log(object.key);
      });' >> "$work/keys"
    cursor="$(printf '%s' "$page" | node -e '
      let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
        const info = JSON.parse(s).result_info ?? {};
        console.log(info.is_truncated ? info.cursor ?? "" : "");
      });')"
    [ -n "$cursor" ] || break
  done
done
sort -o "$work/keys" "$work/keys"
count="$(wc -l < "$work/keys" | tr -d ' ')"
[ "$count" -gt 0 ] || { echo "No logs from that account in the last $days days." >&2; exit 1; }

# Each upload is a header, a blank line, then entries; the file keeps the newest header.
: > "$work/entries"
n=0
while IFS= read -r key; do
  n=$((n + 1))
  ask "$bucket/$key" -o "$work/upload.gz"
  gzip -dc "$work/upload.gz" > "$work/upload.txt"
  awk 'found { print; next } /^$/ { found = 1 }' "$work/upload.txt" >> "$work/entries"
  awk '/^$/ { exit } { print }' "$work/upload.txt" > "$work/header"
done < "$work/keys"

out="wave-log-$account-$(date -u +%F).txt"
{ cat "$work/header"; echo; cat "$work/entries"; } > "$out"
echo "$n uploads joined into $PWD/$out" >&2
echo "$PWD/$out"
