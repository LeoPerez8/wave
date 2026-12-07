/**
 * Why a Playwright run of the desktop app here would show its windows or play its sound on the
 * owner's PC, or null when it wouldn't (#1927). Electron has no headless mode: on Windows its
 * windows open on the desktop, and under WSL, WSLg carries them and the app's sound to the owner's
 * screen and speakers. CI's own runners, and WSL under xvfb-run with no sound server (as
 * scripts/gate.sh runs it), show nothing. `WAVE_SHOW_WINDOWS=1` is the owner asking to see them.
 */
export const shownOnDesktop = (
  env: Readonly<Record<string, string | undefined>>,
  platform: string,
): string | null => {
  if (env["WAVE_SHOW_WINDOWS"] === "1" || env["GITHUB_ACTIONS"] === "true") return null;
  if (platform === "win32")
    return (
      "Electron would open its windows on this PC's desktop. Run the desktop e2e in WSL under " +
      "xvfb-run (scripts/gate.sh does), or let CI's Windows runner check it"
    );
  if (platform !== "linux" || env["WSL_DISTRO_NAME"] === undefined) return null;
  if (env["WAYLAND_DISPLAY"] !== undefined || env["DISPLAY"] === ":0")
    return (
      "WSLg would show Electron's windows on the owner's screen: unset DISPLAY and " +
      "WAYLAND_DISPLAY and run under xvfb-run -a"
    );
  if (env["PULSE_SERVER"]?.includes("/mnt/wslg/") === true)
    return (
      "WSLg's sound server would play the app's sound on the owner's speakers: set " +
      "PULSE_SERVER=unix:/nonexistent/pulse"
    );
  return null;
};
