#!/usr/bin/env bash
# The small Library the smoke check updates over, from the previous release's own schema (#2598).
#   seed.sh <output tar>, from the root of that release's checkout after its install
set -euo pipefail
dir="$(mktemp -d)/seed"
node scripts/perf/seed.ts --local "$dir" --scale 0.1
cat > scripts/perf/smokeCommands.ts <<'TS'
import { seedAnsweredTour, seedOwnership } from "./seedFiles.ts";
const pkg = "dev.leoperez.wave";
console.log(
  JSON.stringify({
    settings: seedAnsweredTour({ pkg, qaTabs: true }),
    ownership: seedOwnership({ pkg, owner: "OWNER" }),
  }),
);
TS
node scripts/perf/smokeCommands.ts > "$dir/commands.json"
tar -C "$dir" -cf "$1" .
ls -l "$1"
