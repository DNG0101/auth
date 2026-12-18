# Smart Print · Merchant identity

[Printing application](https://github.com/DNG0101/smart-print) · [Deployment and acceptance report](https://github.com/DNG0101/smart-print/blob/main/README.md)

This is the authoritative merchant registry and account UI. Use Node 24.24 or newer in the Node 24 line. Clone both projects as sibling folders named auth and smart-print. Run npm ci in each and npm start from smart-print. Open [the local introduction](http://127.0.0.1:3100/auth/). Running this repository alone supplies only account routes. Run npm test here for the isolated authentication suite.

## Account lifecycle

1. Open /auth/?account=create. Use a unique email and a password of 12–128 characters. Duplicate names receive numeric slug suffixes. The UUID remains the business identity.
2. Confirm the email link before signing in. For private loopback development without SMTP, registration activates immediately and reset mail cannot be delivered. Use only synthetic accounts locally. Automated tests capture links in memory.
3. Use /auth/?account=profile to download or copy the shop links and QR codes. Only the customer QR belongs on the counter. Contact and hours are public to link holders. Listing the shop in /auth/?account=existing is optional.
4. Use the signed-in devices list to revoke sessions. Resetting the password revokes all devices. The admin email must be a verified account with a fresh sign-in in the last 15 minutes. Review /auth/?account=admin before suspending an account. Suspension invalidates existing sessions.

## Contract v1

Same-origin JSON POST under /api/v1/auth/. Send the exact configured Origin. Responses are JSON. Failure includes error and reference. No bearer credentials belong in browser storage.

| Action | Input and result |
|---|---|
| create | name, email, password → activation instructions |
| verify-email / reset-password | code from the fragment, plus password for reset → single-use confirmation |
| forgot-password / resend | email → generic response |
| login | email, password, optional shop slug and remember boolean → slug and HttpOnly cookie |
| me / settings | session profile, or update public contact, hours and listed |
| existing | up to 500 opted-in shops |
| qr | customer or merchant role → PNG data URL |
| revoke / logout | device identifier or all, or end current session |
| admin | list accounts or send id and active boolean |

The printing process imports serve, session, shop and the database primitives directly. There is one trusted runtime and no second password store. The shops table holds UUID, unique slug and email, scrypt digest with random salt, public fields and account status. Sessions and email codes store SHA-256 digests of random secrets. SQLite schema creation runs at startup. Trusted sessions renew on profile access and compatible merchant queue heartbeats after half their idle lifetime, bounded by absolute expiry. Renewal retains the existing device identifier and session secret so ongoing document transfers and concurrent tabs are not invalidated; login generates a fresh secret and logout/reset/revocation invalidate it. Default limits are 30 and 90 days. Ordinary sessions use browser-session cookies with an eight-hour server limit.

## Operations

Use a private .env outside Git. Configure the paired host as explained in smart-print. HTTPS requires MAIL_FROM and either SMTP_URL or RESEND_API_KEY. SMTP takes precedence when both are present. Use TLS mail transport and a controlled sender domain. Set ADMIN_EMAIL in lowercase to a mailbox under your control. Do not reuse development databases in production. Reserve memory for two concurrent scrypt calculations at about 128 MiB each, plus the application and proxy. Rate limits live in one process. Configure upstream throttling and overwrite X-Real-IP at the trusted proxy.

Run Platform checks after changes. The workflow tests the sibling project too. The Pages build publishes the static walkthrough from main. The workflow does not release a backend. No third-party mail or live production deployment was tested here. MFA, passkeys, suspicious-login alerts and independent security review remain outstanding.


## GitHub Pages practice mode

Open [Shop setup](https://dng0101.github.io/auth/?account=create) to generate a practice name, a unique pair of demo links, and a printable QR poster. Use fictional names because the name appears in the public link. [Sample shops](https://dng0101.github.io/auth/?account=existing) shows the entries saved on this browser. Removing an entry deletes the shortcut but cannot revoke the standalone link. There are no credentials, permissions or customer files in this mode.

For the local full app, the profile can change its display name without changing its slug. Public shop details include an optional scaled JPEG logo and opt-in phone and WhatsApp numbers. These are visible to anyone with the shop link. The directory listing remains opt-in. Print the customer poster from the profile. Do not display the merchant link on a public poster.

## Connect the public preview to an existing live deployment

After the paired HTTPS service passes its production checks, set `origin` in `deployment.json` to its exact HTTPS origin (no trailing slash or path). Both Pages previews will then show an explicit link to the actual service, preserving supported account/customer/merchant routes. Leave it null until a real host exists. The previews never collect live credentials or documents, and no secrets belong in this file.

Password resets consume the one-time code, replace the password digest and revoke existing sessions in one SQLite transaction. The Pages live-service link also preserves supported account recovery routes and the merchant slug for login. Real reset and verification links must always originate from the configured HTTPS backend.

## Browser-only transfer lab

The advertisement page links to a genuine WebRTC sample document transfer between two browser contexts on the existing smart-print Pages URLs. Pair devices by manually exchanging SDP offer and answer codes privately. The receiving browser stores the built-in sample and allocates a local practice token in IndexedDB. This does not create a centralized merchant account, prove login or replace the production authentication API. No real passwords or customer files should be used on the public educational Pages site.

### Optional Pages practice signaling

Set `practiceSignalOrigin` in deployment.json to the exact HTTPS origin of a trusted Smart Print backend with PRACTICE_SIGNAL=1. Leave it null when no host exists. This enables one-time invitations to exchange WebRTC connection descriptions without manually copying them. It is separate from the real authentication service and never handles passwords or customer files. The existing manual test is unaffected. Both configuration keys are public and must contain no secrets.

### Workflow troubleshooting

The main branch is the current source of truth. GitHub's branch-based Pages deployment can cancel a superseded run if another push arrives before publication. Do not rerun old deployments just to turn historical entries green; verify the newest main commit instead. The platform check waits for the local preview server before starting browser tests, cleans up that server on exit, and tests both manual and automatic practice connections. The Pages site is plain static HTML/JavaScript and includes .nojekyll to avoid unnecessary Jekyll processing. Changes to Pages publishing settings are not required. See [Smart Print Actions](https://github.com/DNG0101/smart-print/actions) for the independent live PeerJS check and production container checks.

### Original account workflow
The live /auth/?account=existing page displays the public opt-in shop directory and, after authentication, the signed-in merchant's own registered account and both shop-specific links. A recently authenticated configured administrator can see registered account metadata. The private endpoint rejects unauthenticated requests and never returns passwords or password hashes. Registration and verification show a direct next-step link to merchant login. The live merchant page accepts credentials directly at its shop-specific URL using the same authoritative auth API.

### Browser-local identity pilot
The GitHub.io creation page now offers fictional local accounts, with `.invalid` test emails and separate test passphrases. A P-256 private key is encrypted using PBKDF2-SHA256 (600,000 iterations) and AES-GCM. The customer slug includes a fingerprint of the public key. Remembered login stores a nonextractable CryptoKey in IndexedDB for up to 30 days; it is not a remote account or a protection against malicious same-origin scripts. Both repositories share the Pages origin. No actual email/password, central account registry, recovery or cross-device merchant login is provided by this mode. Do not use production data.

The public pilot home now presents Create shop and My shops. Registration and saved shops are the primary screens; sample workflows are collapsed under Explore sample shops. Each saved shop has direct merchant/customer links and optional QR sharing. The local-only, non-commercial test notice remains visible.

### Cross-browser access
Export a private encrypted shop backup from My shops, restore it with the original test credentials on another browser, then open the same merchant URL. Pause the old receiver first; orders remain local. To share the public directory across browsers, export the signed public registration and run `node tools/publish-shop.mjs PATH_TO_PUBLIC_JSON` locally with a fine-grained Contents read/write PAT for Auth in `SHOP_REGISTRY_PAT`. No PAT, credentials, encrypted private keys or password verifier enter the public registry. Publication is owner-authorized and manual; this is not automatic centralized registration or commercial hosting.

### Authoritative authentication acceptance
The secure Auth server is the only authority for real accounts. No PAT is required for normal registration or login: the private transactional SQLite database stores salted scrypt digests, verified email, active state, and hashed session secrets. A PAT, if used for owner repository maintenance, stays outside the public application. A separate browser authenticates with the same email and password and receives its own session; merchant authorization is checked against the exact shop slug. The public directory only exposes opted-in public fields; the private registry requires a verified session. Revocation, reset, and suspension invalidate sessions; absolute lifetimes are independently enforced. The Pages test identities and backups are not production authentication. Automated tests exercise independent browser cookie jars, duplicate cookie rejection, public field allowlisting, per-device revocation and reset across both browsers. No real credentials are accepted by the static pilot.
