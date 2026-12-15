// Temporary instrumentation of Expo's generated Activity, only while Gradle builds a lab APK.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { withReplacements } from "./isolation.ts";

export function instrumentActivity(before: string) {
  const header = "class MainActivity : ReactActivity() {";
  if (before.split(header).length !== 2 || before.includes("dispatchTouchEvent"))
    throw new Error("Unexpected generated MainActivity");
  return before.replace(
    header,
    header +
      `
  override fun dispatchTouchEvent(event: android.view.MotionEvent): Boolean {
    if (event.actionMasked == android.view.MotionEvent.ACTION_UP &&
        android.os.Build.VERSION.SDK_INT >= 29 && android.os.Trace.isEnabled()) {
      android.os.Trace.beginSection("WaveLift:\${event.downTime}:\${event.eventTime}")
      android.os.Trace.endSection()
    }
    return super.dispatchTouchEvent(event)
  }
`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const bash = process.argv[2];
  if (!bash || process.env.EXPO_PUBLIC_WAVE_PERF !== "1")
    throw new Error("Use lab-x86.sh from isolation.ts");
  const cwd = "apps/mobile/android";
  const path = cwd + "/app/src/main/java/dev/leoperez/wave/MainActivity.kt";
  const before = readFileSync(path, "utf8");
  withReplacements([{ path, before, after: instrumentActivity(before) }], () =>
    execFileSync(
      bash,
      [
        "./gradlew",
        "assembleRelease",
        "-PreactNativeArchitectures=x86_64",
        "--console=plain",
        "--max-workers=2",
      ],
      { cwd, windowsHide: true, stdio: "inherit" },
    ),
  );
}
