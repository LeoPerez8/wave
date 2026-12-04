import { test } from "node:test";
import { runTextGuard } from "../../../scripts/ci/untranslated-text-report.ts";

test("app UI text comes from the catalogue", () => {
  runTextGuard("apps/mobile/src");
  runTextGuard("apps/mobile/index.web.ts");
});
