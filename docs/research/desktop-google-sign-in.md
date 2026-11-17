# Google sign-in for a desktop Wave

Research for the planned Windows and Linux app, written on 2026-11-17. The question is how a
desktop app signs a user in with Google so that the sync Worker in `apps/sync` accepts it, where
the app keeps the session, and what the Worker and its setup would have to change. The stack
(Electron or Tauri 2) is not chosen and this note does not choose it.

Every external claim has its source next to it. Where I could not confirm something from a
primary source, the text says "unverified". Nothing here was tested against live Google.

## How sign-in works today

The phone asks Android's Credential Manager for a Google ID token. `GoogleSignIn.kt` builds the
request with `GetSignInWithGoogleOption.Builder(webClientId)`, so the token's audience is Wave's
web OAuth client id, the `googleWebClientId` value in `apps/mobile/app.config.ts`. The two Android
OAuth clients that `apps/sync/setup.sh` creates (one per signing certificate) only let Google
recognise the APK by package name and SHA-1. Their ids never appear in a token the Worker sees.
The request sets no nonce.

The native module posts the ID token to `POST /v1/session`. In `apps/sync/src/service.ts`,
`createSession` calls `verifyGoogleIdToken` from `apps/sync/src/google.ts`, which checks:

- the signature, RS256 only, against Google's keys at `https://www.googleapis.com/oauth2/v3/certs`
- `iss` is `accounts.google.com` or `https://accounts.google.com`
- `aud` equals one configured client id, by strict equality (`google.ts:127`)
- `exp`, with five minutes of clock skew
- `sub` is not empty and `email_verified` is `true`

It does not read `azp` or `nonce`. The client id comes from the Worker secret `GOOGLE_CLIENT_ID`
(`worker.ts:21`, passed as `googleClientId` at `worker.ts:102`).

The Worker then applies the allowlist and the account limits, makes a session token from 32
random bytes (43 base64url characters), stores its SHA-256 in the `sessions` table and answers
`{ sessionToken, email }`. The phone drops the ID token. A session ends on sign-out, account
deletion, "Sign Out on All Phones", or 90 days without a request. The `sessions` table has
`token_hash`, `account_id`, `created_at` and `last_used_at`, and nothing that says which device or
platform a session belongs to.

`DELETE /v1/account` needs the session and a second ID token issued in the last five minutes for
the same Google account. `removeAccount` checks that token with the same single client id.

On the phone the session token lives in the native module. `WaveAccountStore.kt` writes it to a
file in no-backup storage, encrypted with an Android Keystore key that can't be exported, and JS
never receives it (`apps/mobile/src/native/waveAccount.ts`). JS can only ask the module to send
`POST /v1/push` and `GET /v1/pull`.

Two things in `docs/spec.md` bear on a desktop app. Out of Scope lists desktop, and a web or
desktop view of the account. Security says "No APK or bundle holds a credential".

## Google's rules for desktop apps

### The client type

Google's guide for installed apps says to "Select the **Desktop app** application type", and the
loopback section repeats it: "Set the application type to **Desktop app**"
(https://developers.google.com/identity/protocols/oauth2/native-app). Creating one needs no extra
information, unlike an Android client's package name and certificate
(https://support.google.com/cloud/answer/15549257).

### The redirect

The loopback redirect is the one Google recommends for "macOS, Linux, and Windows desktop apps".
The redirect URI is "`http://127.0.0.1:port` or `http://[::1]:port`", and the app is told to
"start an HTTP listener on a random available port"
(https://developers.google.com/identity/protocols/oauth2/native-app). Google deprecated loopback
"for iOS, Android, and Chrome OAuth application types", "but will continue to be supported on
desktop apps"
(https://developers.google.com/identity/protocols/oauth2/resources/loopback-migration).

The other two redirects that desktop apps used are gone. "Custom URI schemes are no longer
supported due to the risk of app impersonation"
(https://developers.google.com/identity/protocols/oauth2/native-app), and Google blocked the
copy-and-paste (out-of-band) flow for all clients on January 31, 2023
(https://developers.google.com/identity/protocols/oauth2/resources/oob-migration). So a `wave://`
deep link cannot carry Google's answer back to the app.

RFC 8252 agrees with the loopback choice. Section 7.3 defines `http://127.0.0.1:{port}/{path}`
and `http://[::1]:{port}/{path}` and says "The authorization server MUST allow any port to be
specified at the time of the request". Section 8.3 says "the use of localhost is NOT
RECOMMENDED", so the app uses the IP literal. Appendix B.3 says Windows "Traditional apps
typically use a loopback redirect", and B.5 says "The loopback redirect is the recommended
redirect choice for desktop apps on Linux" (https://www.rfc-editor.org/rfc/rfc8252.txt).

Unverified: Google's page does not say in so many words that a Desktop client needs no registered
redirect URI or that any port is accepted. Its general rule for `redirect_uri` is that it "must
exactly match one of the authorized redirect URIs", and its loopback samples use a bare
`http://127.0.0.1:9004` with no path. I expect Google to follow RFC 8252 section 7.3 for Desktop
clients, but a prototype has to confirm it, and whether a path is allowed.

### The browser

The app must open the system browser. Google's guide says "desktop apps must open the system
browser and supply a local redirect URI", and a request from an embedded web view fails with
`disallowed_useragent` (https://developers.google.com/identity/protocols/oauth2/native-app). The
policy page is stricter in wording: "A developer must not direct a Google OAuth 2.0 authorization
request to an embedded user-agent under the developer's control"
(https://developers.google.com/identity/protocols/oauth2/policies). RFC 8252 section 8.12 says
"native apps MUST NOT use embedded user-agents".

This rules out showing Google's page in an Electron `BrowserWindow` or a Tauri WebView. Both
stacks can open the default browser instead. Electron has `shell.openExternal`, which opens a URL
"in the desktop's default manner" (https://www.electronjs.org/docs/latest/api/shell), and Tauri
has the opener plugin (https://v2.tauri.app/plugin/opener/). RFC 8252 appendix B.5 names
`xdg-open` for Linux.

### PKCE, state and nonce

Google says "Always use PKCE (Proof Key for Code Exchange) when requesting authorization codes"
and recommends the `S256` method
(https://developers.google.com/identity/protocols/oauth2/native-app). RFC 8252 section 6 makes it
a requirement: "Public native app clients MUST implement the Proof Key for Code Exchange (PKCE
[RFC7636]) extension".

RFC 7636 gives the numbers. The verifier is 43 to 128 characters from the unreserved set, and the
RFC recommends making it from 32 random octets (section 4.1). The challenge is
`BASE64URL-ENCODE(SHA256(ASCII(code_verifier)))` (section 4.2)
(https://www.rfc-editor.org/rfc/rfc7636.txt).

The app also sends a `state` value. Google's guide says "The OAuth client must prevent CSRF as
called out in the OAuth2 Specification", and RFC 8252 section 8.9 asks for a high-entropy `state`
and for the app to reject any response that matches no pending request. Section 8.10 says to
store the redirect URI with the pending request.

OpenID Connect lets the request carry a `nonce`, "used to associate a Client session with an ID
Token, and to mitigate replay attacks". It is optional in the code flow, and when the request
sent one, "a nonce Claim MUST be present and its value checked"
(https://openid.net/specs/openid-connect-core-1_0.html, sections 3.1.2.1 and 3.1.3.7). Today
neither the phone nor the Worker uses one.

### The client secret

A Desktop client gets a client secret, and it is not a secret. Google says so three times:

- "Desktop apps are public clients and cannot keep secrets confidential"
  (https://developers.google.com/identity/protocols/oauth2/native-app)
- installed apps embed the client id and "in some cases, a client secret", and "(In this
  context, the client secret is obviously not treated as a secret.)"
  (https://developers.google.com/identity/protocols/oauth2)
- the token exchange table lists `client_secret` as "Optional"
  (https://developers.google.com/identity/protocols/oauth2/native-app)

RFC 8252 section 8.5 says the same of any secret "statically included as part of an app
distributed to multiple users".

Two points stay open. First, "Optional" in the table is not proof that Google's token endpoint
accepts a Desktop client's code exchange with no secret at all. That is unverified. Second,
Google's policy says "You must never commit client credentials into publicly available code
repositories" (https://developers.google.com/identity/protocols/oauth2/policies). Wave's repo is
public. If the exchange needs the secret, the app has to carry it, and the policy and the spec's
"No APK or bundle holds a credential" both need an answer. Since new clients show their secret
only once, at creation (https://support.google.com/cloud/answer/15549257), the setup wizard would
also have to capture it at that moment.

### The ID token

The token response includes an `id_token` only "if your request included an identity scope, such
as `openid`, `profile`, or `email`"
(https://developers.google.com/identity/protocols/oauth2/native-app). Wave needs `openid email`,
since the Worker requires `email` and `email_verified`. The app can ignore the access token and
ask for no refresh token. It needs one ID token, once, the same as the phone.

### Console housekeeping

Google deletes OAuth clients "that have been inactive for six months", with an email 30 days
before and a recovery window of about 30 days (https://support.google.com/cloud/answer/15549257).
A Desktop client created early and used by nobody for half a year would disappear.

The consent screen needs no new review. An app that asks only for name, email and profile is
exempt from the test-user list, the warning screen and the seven-day expiry even in Testing
status (https://support.google.com/cloud/answer/15549945). That matches what `setup.sh` already
tells the owner.

## The audience the Worker would see

OpenID Connect says of `aud`: "It MUST contain the OAuth 2.0 client_id of the Relying Party as an
audience value" (https://openid.net/specs/openid-connect-core-1_0.html, section 2). Google's page
says `aud` "must be one of the OAuth 2.0 client IDs of your application", and that `azp` is "only
needed when the party requesting the ID token is not the same as the audience"
(https://developers.google.com/identity/openid-connect/openid-connect).

The phone is that second case. The Android client asks, the web client is the audience, and so
the Worker sees the web client id. A desktop app that runs the code flow with its own Desktop
client is the first case. The client that asks is the audience, so the ID token's `aud` would be
the Desktop client id, a value the Worker rejects today.

That conclusion is an inference from the two quotes above. Google's cross-client page
(https://developers.google.com/identity/protocols/oauth2/cross-client-identity) says nothing
about Desktop clients, and I found no Google page that shows a Desktop client getting an ID token
for a web client's audience. Treat "the Worker sees a second audience" as likely and unverified.

Google expects backends in this position to check for more than one id: "The value of `aud` in
the ID token is equal to one of your app's client IDs", and "If multiple clients access the
backend server, also manually verify the `aud` claim"
(https://developers.google.com/identity/gsi/web/guides/verify-google-id-token).

## Three ways to sign in

All three end the same way, with the Worker's own session token on the desktop. They differ in
who talks to Google's token endpoint and in what the Worker has to learn.

### A Desktop client, with the flow in the app

The app opens the system browser, listens on a loopback port, exchanges the code with PKCE and
posts the ID token to `POST /v1/session`. This is the flow Google documents for desktop apps. The
Worker's only change is to accept a second audience. The open points are the client secret and
the unverified audience, both above.

### The web client, with the flow in the Worker

The app opens the system browser at a new Worker route. The Worker redirects to Google with the
existing web client id, Google redirects back to a Worker URL, and the Worker exchanges the code
with the web client's secret, which stays a Worker secret. The ID token's audience is the web
client id, so `verifyGoogleIdToken` stays as it is, and no Google secret ships in the app.

The cost is on the Worker side. It gains routes and a confidential secret, the web client gets a
redirect URI (today `setup.sh` leaves that list empty and says "Wave doesn't use the client
secret"), and the Worker has to hand the new session to the right desktop app. That handoff is a
second small protocol with the same requirements as the first one: the browser tab and the app
must be bound together by a value only the app holds, and the result goes back over loopback or a
poll. Google documents no such pattern for desktop apps, so this design would be Wave's own and
needs its own review. It also changes what the Worker is, from a verifier of tokens to an OAuth
client.

### The device flow

Google has a flow for "TVs and Limited Input devices". The app shows a code, the user types it at
a Google URL in any browser, and the app polls for the result. With `email profile` scopes the
response "includes an ID token, an access token, and a refresh token"
(https://developers.google.com/identity/gsi/web/guides/devices). It needs no listener and no
redirect.

It needs a third client type and its `client_secret` on every poll
(https://developers.google.com/identity/protocols/oauth2/limited-input-device), which raises the
same public-repo question as the Desktop client's secret. The audience would be the device
client's id by the same inference as above, unverified. Google built it for devices without a
browser or keyboard, which a desktop is not. It is the fallback if a loopback listener proves
unworkable.

## Where the session rests

The session token is 43 characters and lasts until sign-out or 90 idle days. The phone keeps it
under a key that never leaves hardware-backed storage and out of JS. A desktop can match the
second property, and only part of the first.

### Windows

DPAPI's `CryptProtectData` encrypts with a key tied to the Windows account: "Typically, only a
user with logon credentials that match those of the user who encrypted the data can decrypt the
data", and usually only on the same computer
(https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata). The app
stores the ciphertext itself. The `CRYPTPROTECT_LOCAL_MACHINE` flag would let any user of the
computer decrypt, so Wave would leave it off.

Credential Manager stores the secret for the app. `CredWrite` "creates a new credential or
modifies an existing credential in the user's credential set"
(https://learn.microsoft.com/en-us/windows/win32/api/wincred/nf-wincred-credwritew). A generic
credential holds up to 2,560 bytes, enough for the token, and its `Persist` field decides whether
it stays on this computer (`CRED_PERSIST_LOCAL_MACHINE`) or roams with the profile
(`CRED_PERSIST_ENTERPRISE`)
(https://learn.microsoft.com/en-us/windows/win32/api/wincred/ns-wincred-credentialw).

Both protect against other Windows users and against someone reading the disk. Neither protects
against another program running as the same user. Electron's docs say it of DPAPI directly:
"protected from other users on the same machine, but not from other apps running in the same
userspace" (https://www.electronjs.org/docs/latest/api/safe-storage). The phone's guarantee is
stronger than that, and the spec's threat model would have to say so.

### Linux

The desktop standard is the freedesktop Secret Service API over D-Bus, and libsecret is its
client library (https://gnome.pages.gitlab.gnome.org/libsecret/). While a collection is locked,
its items "may not be modified in any way, and the secret may not be read". Once unlocked, a
service may "allow any client application to access items or collections unlocked by another
client application" (https://specifications.freedesktop.org/secret-service/latest/). I found no
per-application access control in the pages I read, so the protection is again per user, and only
while the keyring is locked.

The harder problem is that a Secret Service may not be running at all, on a minimal window
manager or a headless session. Electron's docs list the stores it knows (`kwallet`, `kwallet5`,
`kwallet6`, `gnome-libsecret`) and say what happens without one: the data is "unprotected as they
are encrypted via hardcoded plaintext password"
(https://www.electronjs.org/docs/latest/api/safe-storage). The app has to decide what it does
then: refuse to stay signed in, keep the session in memory only, or store it with file
permissions as the only protection and say so. That is a product decision.

Unverified from a primary source: that GNOME Keyring and KWallet are the usual Secret Service
providers. The spec pages I read do not name implementations.

### Electron

`safeStorage` "adds extra protection to data being stored on disk by using OS-provided
cryptography systems". It uses DPAPI on Windows and the stores above on Linux, returns
ciphertext, and leaves the file to the app. `getSelectedStorageBackend()` reports which Linux
store is in use, including `basic_text` for none, so the app can detect the unprotected case.
The synchronous calls (`isEncryptionAvailable`, `encryptString`, `decryptString`) are "deprecated
and will be removed in Electron 46", replaced by `isAsyncEncryptionAvailable`,
`encryptStringAsync` and `decryptStringAsync`
(https://www.electronjs.org/docs/latest/api/safe-storage).

To keep the phone's rule that UI code never holds the token, the token would stay in the main
process, with context isolation and the sandbox on and IPC senders validated, as Electron's
security guide lists (https://www.electronjs.org/docs/latest/tutorial/security). The renderer
would get the same narrow interface the phone's JS has.

### Tauri 2

Tauri has no official keychain plugin. The official list (https://v2.tauri.app/plugin/) offers
Stronghold, an "Encrypted, secure database" that needs a password or a key derived from one
(https://v2.tauri.app/plugin/stronghold/), and Store, a key-value file whose page mentions no
encryption (https://v2.tauri.app/plugin/store/). Stronghold moves the problem to where its
password lives.

The usual route is Rust code in the app's core, which Tauri's security model leaves
unconstrained while the WebView reaches it only through IPC commands and capabilities
(https://v2.tauri.app/security/). The `keyring` crate (https://docs.rs/keyring/latest/keyring/,
version 4.2.0) lists store crates named `windows-native-keyring-store`,
`dbus-secret-service-keyring-store`, `zbus-secret-service-keyring-store` and
`linux-keyutils-keyring-store`. Unverified: which OS facility each one uses. The names suggest
Credential Manager, Secret Service and kernel keyutils, but the pages I could read do not say so.
Keeping the token in Rust gives Tauri the same split the phone has between native code and JS.

For the redirect, the community plugin `tauri-plugin-oauth` "spawns a temporary localhost server
to capture OAuth redirects" and tells the app to verify the URL it receives
(https://github.com/FabianLars/tauri-plugin-oauth). It is not an official plugin. A loopback
listener is also a few lines of Rust, or of Node in Electron's main process, so neither stack
depends on a library for it.

### What both stacks leave to Wave

The listener itself. RFC 8252 asks that it bind only to the loopback address, live only for the
length of one sign-in and accept only the response to a request it has pending (sections 7.3, 8.3
and 8.9, and appendix B.3 for Windows socket options, B.5 for Linux)
(https://www.rfc-editor.org/rfc/rfc8252.txt).

## What the Worker and its setup would change

The session token, the `Authorization` header, push, pull, sign-out and "sign out everywhere"
need no change under any of the three flows. A desktop is one more holder of a session. What
changes depends on the flow.

### With a Desktop client or the device flow

- `verifyGoogleIdToken` takes a set of client ids where it takes one, and `aud` must be a member.
  Both callers use it, `createSession` and `removeAccount`, so account deletion from the desktop
  works with the same change.
- `Env` in `worker.ts` gains the desktop client id, either as a second setting or as a list in
  `GOOGLE_CLIENT_ID`. The README's configuration table and the "Extending it" steps cover how a
  setting is added. A client id is public, as `googleWebClientId` in `app.config.ts` already is.
- The tests' fake Google signs tokens for a second audience, and a test shows that a token for an
  unknown audience still fails.
- Optional hardening, worth deciding at the same time: the desktop sends a `nonce` and the Worker
  checks it. The Worker would need a way to know the expected value, which is new state, so this
  is a design question and not a small patch.
- `setup.sh` gains a stage that creates the Desktop app client (or the TV client), validates its
  id with the regex it already uses, stores it for the Worker and writes it to the desktop app's
  config. If the app turns out to need the client secret, the stage also has to capture it, and
  the owner has to decide where it lives given the public repo.

### With the flow in the Worker

- New routes to start sign-in, receive Google's redirect and hand over the session, with their
  own rate limits beside the existing ones in `wrangler.toml`.
- A new Worker secret for the web client's secret, and a redirect URI on the web client in the
  Cloud Console. Stage 5 of `setup.sh` and its wording change.
- Short-lived state for pending sign-ins, in Turso or another store.
- `verifyGoogleIdToken` and `GOOGLE_CLIENT_ID` stay as they are. Deleting the account from the
  desktop needs the same route again for the fresh ID token, or a variant of it.

### Under any flow

- The spec. Out of Scope stops listing desktop. "Signing in", "Security" and the accepted risks
  gain the desktop's storage guarantees, which are weaker than the phone's. The wording "phones"
  (and "Sign Out on All Phones") covers a desktop only by stretching it.
- Sessions carry no device label. Nothing forces one, but a desktop is the first second kind of
  device, and a later "where am I signed in" screen would need a column. Adding it with the
  desktop work is cheaper than migrating later.
- The desktop needs its own `phoneId` (32 random hex digits per install), since merging uses it
  with `changedAt`.
- The Soulseek routes follow the phone's rule that only native code sends them with the session.
  The desktop needs the same boundary or a decision to leave those routes out.
- Order of release. The Worker is deployed by hand from the owner's machine and goes out before
  any app that needs it.

## Open risks

1. The audience of an ID token from a Desktop client is inferred, not observed. A one-hour
   prototype against a real Desktop client settles it, along with whether Google accepts the code
   exchange without the client secret and whether any loopback port and path work unregistered.
2. If the secret is required, shipping it conflicts with Google's policy on public repositories
   and with the spec's "No APK or bundle holds a credential". Moving the flow into the Worker
   avoids that and costs a larger Worker.
3. Desktop storage protects the session from other users and from disk theft, not from other
   programs running as the same user. The phone's model does not have that gap.
4. A Linux system with no Secret Service leaves the session without OS protection. Electron
   reports the case as `basic_text`. Wave needs a stated behaviour for it on either stack.
5. Google deletes OAuth clients unused for six months. A client made at design time can vanish
   before the desktop app ships.
6. Electron removes the synchronous `safeStorage` calls in version 46. New code should start on
   the async ones.
7. Tauri has no official keychain plugin or OAuth plugin. The token storage and the listener
   would be Wave's own Rust code or community crates, which the repo would then have to audit and
   pin.
8. A Worker-side flow is not a pattern Google documents for desktop apps. It would need a
   written design and a security review before anyone builds it.
9. The loopback listener is new attack-facing code on the user's machine. RFC 8252 sections 7.3
   and 8 are the checklist for it.
10. Parts of Google's OpenID Connect page reached me truncated, so its token validation steps are
    cited here from the OpenID Connect Core spec instead.

## Sources

Google

- https://developers.google.com/identity/protocols/oauth2/native-app
- https://developers.google.com/identity/protocols/oauth2
- https://developers.google.com/identity/protocols/oauth2/policies
- https://developers.google.com/identity/protocols/oauth2/resources/loopback-migration
- https://developers.google.com/identity/protocols/oauth2/resources/oob-migration
- https://developers.google.com/identity/protocols/oauth2/cross-client-identity
- https://developers.google.com/identity/protocols/oauth2/limited-input-device
- https://developers.google.com/identity/gsi/web/guides/devices
- https://developers.google.com/identity/gsi/web/guides/verify-google-id-token
- https://developers.google.com/identity/openid-connect/openid-connect
- https://support.google.com/cloud/answer/15549257
- https://support.google.com/cloud/answer/15549945

Standards

- https://www.rfc-editor.org/rfc/rfc8252.txt
- https://www.rfc-editor.org/rfc/rfc7636.txt
- https://openid.net/specs/openid-connect-core-1_0.html
- https://specifications.freedesktop.org/secret-service/latest/

Platforms and stacks

- https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata
- https://learn.microsoft.com/en-us/windows/win32/api/wincred/nf-wincred-credwritew
- https://learn.microsoft.com/en-us/windows/win32/api/wincred/ns-wincred-credentialw
- https://gnome.pages.gitlab.gnome.org/libsecret/
- https://www.electronjs.org/docs/latest/api/safe-storage
- https://www.electronjs.org/docs/latest/api/shell
- https://www.electronjs.org/docs/latest/tutorial/security
- https://v2.tauri.app/plugin/
- https://v2.tauri.app/plugin/stronghold/
- https://v2.tauri.app/plugin/store/
- https://v2.tauri.app/plugin/opener/
- https://v2.tauri.app/security/
- https://github.com/FabianLars/tauri-plugin-oauth
- https://docs.rs/keyring/latest/keyring/

Wave

- `docs/spec.md`, "Wave account and sync" and "Security"
- `apps/sync/src/google.ts`, `apps/sync/src/service.ts`, `apps/sync/src/worker.ts`
- `apps/sync/setup.sh`, `apps/sync/README.md`
- `apps/mobile/modules/wave-native/android/src/main/java/expo/modules/wavenative/account/`
- `apps/mobile/src/native/waveAccount.ts`, `apps/mobile/app.config.ts`
