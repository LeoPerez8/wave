# Release platform checks

Use a disposable test account and isolated profiles. Record the tag, artifact digest,
OS version, date, expected behavior and observed result. Keep account identifiers,
tokens and raw device logs out of public reports.

## Android

1. Download the APK from the tagged Wave release. Match its SHA-256 to the release
   asset digest. Run `apksigner verify -v --print-certs` and compare the sole v3
   signer's SHA-256 to the release signer in `scripts/ci/sign-apk.sh`.
2. Compare `aapt dump permissions` on this APK and the previous channel release.
   Account for each change. Extract `AndroidManifest.xml` and read the Expo
   `CODE_SIGNING_CERTIFICATE` and `CODE_SIGNING_METADATA` entries with
   `manifestMetaData` in `scripts/ci/apk-version.ts`. Compare the parsed X.509
   certificate to the one in `apps/mobile/certs` at the tagged commit and the
   metadata to `apps/mobile/plugins/updateSigning.ts`.
3. On a test phone, deny microphone and screen capture, then grant and revoke each.
   Confirm capture only starts with consent. Turn off log uploads, reopen the app
   and confirm no new uploads. Confirm the next signed channel update installs
   and the displayed version matches the expected release.

## Desktop and account lifecycle

1. Check the packaged Windows and Linux installers against the release manifest.
   With the OS credential store available, sign in, restart, then sign out and
   restart again. Check that the session persists only until sign-out. On Linux
   repeat with no supported secret store and confirm the session ends on exit.
2. Sign in on two test clients. Revoke all sessions and confirm both require a new
   sign-in on the next sync. Repeat with a disposable account, cancel deletion
   during confirmation and verify the account remains usable.
3. Complete deletion only for the disposable account. Confirm both clients lose
   access and a fresh profile signing in again receives no previous synced rows.
   Record server-side deletion separately using approved test-environment evidence.
