#!/usr/bin/env bash
# The fast repo-wide checks, about 5 s. Tests near a change can't catch what these catch.
# The gate (scripts/gate.sh) runs it before an integration branch lands. The slow
# guard, performanceGuards.test.ts (about 150 s), stays in the full suite.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

pnpm -s lint --quiet
node scripts/ci/client-imports.ts
node --test scripts/ci/client-imports.test.ts >/dev/null
node scripts/ci/silent-processes.ts

if [ -d apps/mobile/node_modules ]; then
  (
    cd apps/mobile
    node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test \
      src/hermes.test.ts src/perf/memoDependencies.test.ts src/untranslatedText.test.ts \
      src/home/handStyling.test.ts src/library/sharedStyling.test.ts \
      src/nowPlaying/sharedTextAndTokens.test.ts src/settings/settingsAreaStyle.test.ts \
      src/appStyling.test.ts >/dev/null
    node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test \
      --test-name-pattern='presses outside the shared buttons' \
      src/perf/performanceGuards.test.ts >/dev/null
  )
else
  echo "Skipping mobile guards; run scripts/install-for.sh mobile to run them."
fi

if [ -d apps/desktop/node_modules ]; then
  node --test apps/desktop/src/untranslatedText.test.ts >/dev/null
else
  echo "Skipping desktop guards; run scripts/install-for.sh desktop to run them."
fi
