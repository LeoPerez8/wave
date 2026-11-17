# Desktop updates and signing: Electron and Tauri on Windows and Linux

Research for a desktop version of Wave on Windows and Linux, released on the `ti` and `main`
channels with the same version numbers as Android. It compares Electron and Tauri 2 and leaves the
choice open. Every source was read on 2026-11-17, and prices carry that date. A claim marked
"unverified" has no primary source behind it in this run.

## How Android releases work today

1. Every push to `main` that changes the app gets a bot commit, a `v<version>-ti` tag and a GitHub
   prerelease on the `ti` channel. The `main` channel gets a version only through the Promote
   workflow, which the owner approves in the `main` GitHub Environment (`docs/spec.md`, Build and CI).
2. The CI run that builds an APK fixes its channel in it. Local builds have updates off.
3. A JS-only change goes out as an expo-updates bundle from `apps/updates` (a Cloudflare Worker and
   R2). The runtime version ties a bundle to APKs with the same native side. A native change
   arrives as an APK that Wave installs after a tap.
4. CI signs each bundle and each APK's metadata (version, runtime version, URL, size, SHA-256,
   channel) with `UPDATES_SIGNING_KEY`. The phone checks them against the certificate inside its own
   APK. The Worker holds no key, so someone who controls Cloudflare or the storage can't run code on
   phones (`docs/spec.md`, Security).
5. Only the release job signs APKs, with keys that live in the `ti` and `main` Environments. PR
   runs see no secret, and every job runs on `ubuntu-latest`.

## Comparison

| Question | Tauri 2 updater plugin | electron-updater 6 (electron-builder 26, stable) | electron-updater 7 (electron-builder 27, alpha) | Electron `autoUpdater` (Squirrel.Windows) |
| --- | --- | --- | --- | --- |
| Windows update format | NSIS `-setup.exe` or `.msi` | NSIS installer | NSIS installer | Squirrel `.nupkg`, or MSIX |
| Linux update format | AppImage only | AppImage, deb, rpm, pacman | Same | None |
| Check against a key inside the app | Yes, mandatory, minisign public key in the config | No signed manifest. `sha512` from the manifest, plus the Authenticode publisher name on Windows | Yes, Ed25519 key list in `app-update.yml` | No |
| What the signature covers | The artifact, and the version when the signature records it | Nothing on Linux. The installer's publisher on Windows | Version, rollout percentage, each file's URL, hash and size | Nothing |
| Channel fixed at build time | Yes, the endpoint URL is in the config or in Rust code | Yes, if the app never sets `autoUpdater.channel` | Same | The app sets the feed URL in code |
| JS-only update without an installer | No | No. Block-level differential download of the full installer | Same | No. Squirrel delta packages |
| Works with an unsigned Windows build | Yes | Yes, without the publisher check | Yes | Yes |
| Could `apps/updates` host it | Yes, a JSON response and files | Yes, generic HTTPS or R2 provider | Yes | Static files |

## Updaters

### Tauri updater plugin

The plugin refuses an update without a valid signature, and the docs say this "cannot be disabled"
(https://v2.tauri.app/plugin/updater/). `tauri signer generate` makes the key pair. The public key
goes into `tauri.conf.json` as `plugins.updater.pubkey`, so it ships inside the installed app. The
build reads the private key from `TAURI_SIGNING_PRIVATE_KEY`. With
`bundle.createUpdaterArtifacts: true` the build writes a `.sig` file next to the NSIS installer, the
MSI and the AppImage. Those installers are the update payloads. Losing the private key means
installed apps can never update again, the same rule as `UPDATES_SIGNING_KEY`.

The app asks one or more `endpoints` for an update. A URL can contain `{{current_version}}`,
`{{target}}` and `{{arch}}`. The endpoint is a static JSON file or a server that answers 204 for
"nothing new" and 200 with `version`, `url` and `signature`. Production builds require TLS. A
Worker route per channel would fit `apps/updates` as it is.

The signature is a minisign signature of the artifact. The endpoint response is not signed. The
plugin's source says so and closes the gap by comparing the announced version with the version
recorded in the signature's trusted comment, which minisign's global signature covers
(https://github.com/tauri-apps/plugins-workspace/blob/v2/plugins/updater/src/updater.rs,
`verify_signed_version`). A config flag `requireSignedVersion` rejects signatures that carry no
version. I read this on the `v2` branch and did not check which released plugin version first
includes it. The signature does not record the channel. Android's signed APK metadata does. On
desktop the version string would have to carry it: `0.68.0-ti` and `0.68.0` are different signed
versions.

The default rule installs a release only when its version is greater than the current one. A
`version_comparator` in Rust can allow a downgrade, which is what a rollback needs. On Windows the
app exits when the installer starts, and `installMode` picks passive, basic UI or quiet. On Linux
the updater replaces the AppImage file. A deb or rpm install does not self-update.

Channel at build time fits: the endpoint list is build configuration, and CI can write a different
URL for `ti` and `main` the way `scripts/ci/update-config.ts` does for the APK. The Rust builder can
also set endpoints and the public key at run time, so the fixed channel holds only if Wave's code
never does that.

JS-only updates don't exist in the official plugin. Each update is the whole installer or AppImage.
Third-party projects that swap a Tauri app's web assets exist, but I did not review any, so treat
that route as unverified.

### Electron's built-in autoUpdater and Squirrel.Windows

Electron's `autoUpdater` module supports macOS and Windows only: "There is no built-in support for
auto-updater on Linux" (https://www.electronjs.org/docs/latest/api/auto-updater). On Windows it
wraps Squirrel.Windows for apps packaged with electron-winstaller or the Forge Squirrel maker, and
an MSIX updater when the app runs as an MSIX package. The app calls `setFeedURL` in its own code.
Squirrel reads a `RELEASES` file that lists each package with a SHA-1 and a size. Electron's docs
describe no check of a publisher signature or of a key held by the app, so the feed's host decides
what installs. That fails Wave's threat model as it stands.

Electron's free service update.electronjs.org serves public GitHub repos from GitHub Releases
(https://www.electronjs.org/docs/latest/tutorial/updates). electron-builder calls its own
Squirrel.Windows target "maintained, but deprecated" and tells users to pick NSIS
(https://www.electron.build/squirrel-windows), and its updater does not support Squirrel.Windows
(https://www.electron.build/auto-update).

### electron-updater with electron-builder

electron-updater is the updater most Electron apps outside the Forge world use. It updates NSIS
installs on Windows and AppImage, deb, rpm and pacman on Linux (https://www.electron.build/auto-update).
The build writes `app-update.yml` into the app's resources with the feed, and publishes a manifest
(`latest.yml`, or `<channel>.yml`) with each file's URL, `sha512` and size. Providers include
GitHub Releases, S3, Cloudflare R2 and any HTTPS server.

On the stable line (electron-builder 26.18, electron-updater 6.8, npm `latest` on 2026-11-17) the
checks are these. The download must match the manifest's `sha512`. On Windows the updater also
reads the installer's Authenticode signature and refuses it unless the publisher name matches the
`publisherName` that the build wrote into `app-update.yml` from the signing certificate. An
unsigned Windows build has no publisher check. On Linux the docs say "AppImage has no package
signature check at all", deb has none, and rpm has one only with `allowUnverifiedLinuxPackages`
set to false. So on stable, whoever can write the manifest and the files can ship code to every
Linux install and to every unsigned Windows install. Only HTTPS and the storage's access control
stand in the way. A `verifyUpdateFile` hook exists for a custom check, which would be Wave's own
code to write and test.

The v27 line adds signed update manifests
(https://github.com/electron-userland/electron-builder/blob/master/website/docs/features/signed-update-manifests.md).
The build signs the manifest's version, rollout percentage, minimum system version and each file's
URL, hash and size with an Ed25519 key from `ELECTRON_BUILDER_UPDATE_SIGN_KEY`. The matching public
keys go into `app-update.yml` as `updateManifestPublicKey`, a list, so a key can rotate. The
updater fails closed. That matches Android's design closely. It was still alpha on 2026-11-17
(`next` is 27.0.0-alpha.14 with electron-updater 7.0.0-alpha.13), and the 26.18.1 `AppUpdater.ts`
has no trace of the feature.

Channels come from the version's prerelease suffix (`-beta`, `-alpha`, nothing for `latest`), and
an app can switch with `autoUpdater.channel` at run time
(https://www.electron.build/tutorials/release-using-channels). The docs say "Do not call
setFeedURL". A channel fixed at build time fits when CI writes the feed and Wave never sets
`autoUpdater.channel`. Whether a custom suffix such as `-ti` produces a `ti.yml` the same way is
unverified. A separate feed URL per channel avoids the question.

deb, rpm and pacman updates run the package manager through pkexec or sudo, so the user types a
password on each update. AppImage updates need no elevation.

### JS-only updates on Electron

Electron has no official way to replace only the JS. electron-updater's differential download uses
a `.blockmap` and HTTP Range requests to fetch only changed blocks, then installs the full
installer or AppImage, so it saves bytes and nothing else. Swapping `app.asar` by hand conflicts with
Electron's ASAR integrity: with the `EnableEmbeddedAsarIntegrityValidation` and
`OnlyLoadAppFromAsar` fuses the executable holds the archive's hash and the app quits on a mismatch
(https://www.electronjs.org/docs/latest/tutorial/asar-integrity). That protection covers Windows
and macOS, not Linux. A custom bundle loader checked against Wave's own key is possible on either
stack, but it is new security-critical code that no vendor maintains.

The Android split between a bundle and an APK has no desktop equivalent in either official
updater. Every desktop release would be a full build for each OS. The kept-APK repack shortcut
does not carry over.

## Windows signing

### What an unsigned installer shows

An unsigned download gets the SmartScreen dialog "Windows protected your PC", and the user must
choose "Run anyway". Company policy can remove that choice
(https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation). An
unsigned file's reputation starts from zero with every new version, so a project that releases on
every push would show the warning on every manual download. Windows 11's Smart App Control in
enforcement mode blocks unknown unsigned code outright
(https://learn.microsoft.com/en-us/windows/apps/develop/smart-app-control/overview), and Tauri's
docs note the user can't allow a single app (https://v2.tauri.app/distribute/sign/windows/).
Microsoft's page does not describe what an in-app update looks like. An installer that the app
downloads itself may not carry the browser's download mark that SmartScreen keys on, but I found
no primary source for that, so it is unverified.

### What a certificate buys

Signing no longer removes the first warning. Microsoft's Trusted Root Program dropped the EV
identifiers in 2024, and an EV certificate now builds reputation the same way an OV certificate
does (https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/distribution-feature-status).
A signed file shows the publisher's name, and its reputation carries from one release to the next
as long as the signing identity stays the same. Microsoft gives no threshold and says it "can take
several weeks and hundreds of clean installs". Electron's code-signing tutorial still says only EV
is worth having. Microsoft's pages are newer and they own the behaviour, so I follow them.

Since June 2023 the CA/Browser Forum requires the private key of a code-signing certificate to
live on a hardware token or an HSM, so CI can't hold a `.pfx` file as a secret
(https://www.electronjs.org/docs/latest/tutorial/code-signing and Microsoft's options page below).
CI signing needs a cloud signing service.

### Options and prices on 2026-11-17

Microsoft's own summary is at
https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options.

- Azure Artifact Signing, the renamed Trusted Signing, costs about $9.99 a month on the Basic plan
  with 5,000 signatures a month. The pricing page loads its figures by script, so the number comes
  from Microsoft's Learn pages. It signs from CI without a token. Eligibility rules it out for now:
  "Individual developers must be located in the United States or Canada", and organizations must
  be in the US, Canada, the EU, the UK and a few other listed countries
  (https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart). Brazil is in neither
  list. The service has a Brazil South region, but that is where resources live.
- An OV certificate from a CA costs $150 to $300 a year by Microsoft's estimate. SSL.com lists OV
  code signing at $129 a year for one year, plus key storage: a YubiKey at $379, or an attestation
  fee of $75 for an Azure or Google cloud HSM you run yourself
  (https://www.ssl.com/certificates/code-signing/buy/). OV validates an organization. Whether a
  CA will issue to a Brazilian individual, and under what name, is unverified.
- An EV certificate costs $400 or more a year by Microsoft's estimate and gives no SmartScreen
  advantage now.
- Certum sells an "Open Source Code Signing" certificate issued to a natural person, with the
  subject prefixed "Open Source Developer": €49 in the SimplySign cloud, or €69 as a set with a
  card and reader (https://shop.certum.eu/open-source-code-signing-on-simplysign.html,
  https://shop.certum.eu/open-source-code-signing.html). The cloud version needs the SimplySign
  phone app to generate access codes and a desktop app to reach the virtual card, which reads like
  a signing step a person performs, not a CI job. Availability to a resident of Brazil and the
  validity period are unverified.
- SignPath Foundation signs open source projects for free with a certificate issued to SignPath
  Foundation, so Windows shows that name as the publisher (https://signpath.org/terms). The
  conditions that bite for Wave: an OSI-approved licence for every component (the repo has no
  LICENSE file today), an existing release in the form to be signed, a "Code signing policy" page
  with roles and a privacy statement, MFA, builds that SignPath can verify came from the repo, and
  "Every release needs manual approval for signing". That last one clashes with a `ti` release on
  every push. SignPath decides who gets in and says it requires "a certain verifiable reputation"
  for downloadable programs.
- The Microsoft Store re-signs MSIX packages for free and its installs never show SmartScreen.
  Tauri builds no MSIX, so a Tauri app goes to the Store as an EXE or MSI that the publisher
  signs and updates itself (https://v2.tauri.app/distribute/microsoft-store/). Electron can
  produce MSIX. The Store has its own review and its own update path, which sits outside the `ti`
  and `main` channels.

### How signing meets the updater

On Tauri the Authenticode signature and the update signature are independent. An unsigned or
SignPath-signed build updates the same way, because the minisign key does the trust work. Tauri
calls any signing tool through `bundle.windows.signCommand`
(https://v2.tauri.app/distribute/sign/windows/).

On stable electron-updater the Windows publisher check is the only cryptographic tie between an
install and its updates. It pins the certificate's subject name, so changing the certificate's
name (a move from one CA or signing service to another, or from SignPath Foundation to an own
certificate) breaks updates for installs that pinned the old name unless a build lists both names
first. With v27's signed manifests the Authenticode identity stops mattering for update trust.

## Linux packaging

| Format | Who updates it | Signature | Tauri | electron-builder |
| --- | --- | --- | --- | --- |
| AppImage | The app itself | Optional embedded GPG signature that nothing checks at launch | Yes, the only self-updating Linux format | Yes, a default target, self-updating |
| deb | apt, if you run a repository. electron-updater can install a downloaded deb with elevation | apt checks the repository's signed index, not the file | Yes | Yes |
| rpm | dnf or zypper, if you run a repository. electron-updater likewise | GPG signature inside the package | Yes, signs with `TAURI_SIGNING_RPM_KEY` | Yes |
| Flatpak | The `flatpak` tool or the software centre | GPG-signed OSTree repository | Via Flathub, manual manifest | Target exists, updates "not via" electron-builder |
| Snap | snapd, automatically | Store-signed assertions | Manual snapcraft file, `core22` | Yes, a default target |

AppImage is the one format where both stacks update themselves without root. An AppImage can
carry a GPG signature (`appimagetool --sign`), but the runtime does not check it. Tauri's docs say
"AppImage does not validate the signature", and the user would have to run a separate tool
(https://v2.tauri.app/distribute/sign/linux/, https://docs.appimage.org/packaging-guide/optional/signatures.html).
The updater's own check is what counts: minisign on Tauri, the signed manifest on electron-builder
27, and nothing on electron-builder 26. The AppImage project's own update scheme (zsync update
information and AppImageUpdate) is a third mechanism that neither stack uses, and the AppImage docs
note that electron-builder "promotes its own updater scheme"
(https://docs.appimage.org/packaging-guide/optional/updates.html).

Tauri's AppImage must be built on the oldest system it should run on, because it links against the
system's glibc and WebKitGTK 4.1. The docs name Ubuntu 22.04 as the base and put the size at 70 MB
or more. A music player also needs `bundleMediaFramework` to bring GStreamer along
(https://v2.tauri.app/distribute/appimage/). The web view is the distribution's WebKitGTK, so
rendering and audio behaviour vary by distro. Electron bundles Chromium, so it does not.

deb and rpm suit users who want a system package. A self-hosted apt or dnf repository would give
them updates through the package manager, signed with a GPG key CI holds, and would be a second
update path next to the in-app one. Tauri signs rpm files when `TAURI_SIGNING_RPM_KEY` is set
(https://v2.tauri.app/distribute/rpm/). Its deb guide has no signing step.

Flatpak and Snap take updates away from the app. A Flatpak repository is signed with the
repository owner's GPG key (https://docs.flatpak.org/en/latest/hosting-a-repository.html). Flathub
builds from a manifest in its own infrastructure with no network access during the build and
reviews submissions (https://docs.flathub.org/docs/for-app-authors/requirements). Snaps install and
refresh through snapd, the Snap Store vouches for them with signed assertions
(https://snapcraft.io/docs/explanation/security/assertions/), and each snap has `stable`,
`candidate`, `beta` and `edge` channels that the user picks at install time
(https://snapcraft.io/docs/explanation/how-snaps-work/channels-and-tracks/). In both stores the
user or the store chooses the channel and the store's key signs the update, so neither meets "the
channel is fixed at build time and the app checks its own key". They could still be extra
distribution points with in-app updates turned off.

## CI

GitHub's standard hosted runners are free for public repositories
(https://docs.github.com/en/billing/concepts/product-billing/github-actions). The labels on
2026-11-17 include `windows-latest` (Windows Server 2025), `windows-2022`, `windows-11-arm`,
`ubuntu-22.04`, `ubuntu-24.04`, `ubuntu-26.04` and their `-arm` variants
(https://docs.github.com/en/actions/reference/runners/github-hosted-runners). `ubuntu-latest` is
24.04 today, newer than the base Tauri wants for an AppImage.

Tauri's pipeline guide builds on a matrix of `ubuntu-22.04`, `ubuntu-22.04-arm` and
`windows-latest` with `tauri-apps/tauri-action`, which can also write the updater's `latest.json`
(https://v2.tauri.app/distribute/pipelines/github/). The Linux job installs
`libwebkit2gtk-4.1-dev`, `libappindicator3-dev`, `librsvg2-dev` and `patchelf`. Tauri builds the
Windows installer on Windows. Cross-compiling from Linux exists but needs a custom sign command and
is the less-travelled path. Rust builds add compile time and a cache to manage.

electron-builder builds Linux targets on Linux and NSIS on Windows. It can build NSIS from Linux
too, and jsign signs Windows files from a Linux runner, including through Azure Artifact Signing
(https://www.electronjs.org/docs/latest/tutorial/code-signing).

What changes against today's workflows:

- A Windows job joins CI. Today every job is `ubuntu-latest`.
- The release job's rule can stay: build jobs produce unsigned artifacts with no secrets, and one
  job in the `ti` or `main` Environment signs. Both the Tauri update key and the electron-builder
  manifest key are environment variables, so they fit an Environment secret like
  `UPDATES_SIGNING_KEY`. Tauri signs update artifacts during `tauri build` by default. The CLI
  also has a `tauri signer sign` command that could sign in a later job, which I did not test.
- SignPath's flow signs through its own service after a manual approval, which sits where the
  release job signs today.
- The third-party actions need SHA pins like the rest of the workflows.
- The Rollback workflow's trick of republishing an older bundle under a new id has no direct
  match. A desktop rollback republishes an older installer, and the app must allow the downgrade
  (`version_comparator` on Tauri, `allowDowngrade` on electron-updater) or CI must rebuild the old
  commit under a new version.

## Open risks

- No route to a trusted Windows signature is confirmed for an individual in Brazil. Azure Artifact
  Signing excludes the owner, Certum's and other CAs' terms for a Brazilian individual are
  unverified, and SignPath needs a licence, a public reputation and a manual approval for each
  release.
- Shipping unsigned on Windows means a SmartScreen warning on every manual download and a block
  under Smart App Control. Even with a certificate the first releases still warn.
- Authenticode key storage rules push signing to a cloud service. A phone-app approval step
  (Certum SimplySign) may not run unattended in CI. Unverified.
- electron-updater's stable line has no check against a key in the app. Meeting the Android bar on
  Electron today means the v27 alpha or a custom `verifyUpdateFile`. Electron's built-in updater
  never meets it.
- Tauri's version binding (`requireSignedVersion`) is in the plugin's `v2` branch. The released
  version that includes it needs checking before relying on it. Without it, a tampered endpoint
  could offer an older signed installer under a newer version number.
- Neither updater signs the channel. Keeping `ti` and `main` apart rests on separate endpoints and
  on the `-ti` suffix in the signed version. Promotion already rebuilds on Android, and it would
  have to on desktop, since the channel sits in the build.
- MSI versions cap the minor field at 255 and need numeric fields (Tauri config reference,
  https://v2.tauri.app/reference/config/). Wave is at 0.68 and bumps the minor on each `feat/` PR,
  and `-ti` isn't numeric. NSIS has no such cap, so MSI is the format to skip or to give a mapped
  version.
- No JS-only updates. Each release is a full build per OS and a download of tens of megabytes
  (less with electron-updater's differential download). A release on every push to `main` is a
  heavier habit on desktop than on Android.
- Linux has one self-updating format that needs no root, the AppImage. Its embedded GPG signature
  protects nobody, so first-download trust on Linux rests on HTTPS and GitHub.
- Tauri on Linux depends on the distro's WebKitGTK and GStreamer for playback. That is outside
  this question, but it decides how much the Linux build can be trusted to behave the same
  everywhere.
- A lost update key strands every install, on both stacks, exactly as on Android. A second
  trusted key from day one is possible on electron-builder 27 (key list) and on Tauri only through
  code that sets the public key at run time.
- The Microsoft docs disagree with each other on Artifact Signing's country list (the quickstart
  lists more countries than the options page). Neither lists Brazil. Recheck before deciding,
  since the list has grown before.
