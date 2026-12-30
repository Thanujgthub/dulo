# Security

## Supported versions

| Version | Supported |
|---|---|
| 0.3.x | yes |
| older | no |

## Report a vulnerability

Use GitHub [Private Vulnerability Reporting](https://github.com/Thanujgthub/dulo/security/advisories/new). Do not open a public issue for a security problem.

Include the Dulo version, your operating system (`Windows 10`, `Windows 11`, or `macOS` version and chip), and clear steps to reproduce. Leave out OAuth tokens, bucket keys, personal recordings, and local file contents.

## Security model

- **No Dulo server, no tracking, no accounts.** Dulo does not run a backend server and sends no telemetry or analytics. Recordings, settings, speaker notes, and looks stay on your computer unless you explicitly create a link (or opt into **Have the link ready sooner** in Settings).
- **Sandboxed renderer and narrow IPC.** Renderer windows run sandboxed with strict Content Security Policies (`default-src 'none'`), blocked navigation (`will-navigate`), and blocked external `http(s)/ws(s)` requests inside Electron's session. Pages communicate with the main process only through the allowlisted `window.dulo` bridge in `src/preload.cjs`.
- **On-device camera and pointer handling.** Face detection (`src/look.js`) and background segmentation (`src/blur.js`) run locally via MediaPipe (`0.10.35`, pinned before 1.x telemetry) and WebGL2. Mouse/key polling in `src/pointer.js` only reads pointer coordinates, click/key-down state for smart zoom, and pressed shortcut combinations when **Show shortcuts** is enabled — it never logs typed text or stores input history.
- **Google Drive (`drive.file` scope).** Google sign-in uses PKCE in your system browser with a loopback redirect (`127.0.0.1`). Dulo requests only `https://www.googleapis.com/auth/drive.file`, so it can see and manage only the `Dulo` folder and files it created itself. Refresh tokens are encrypted at rest with Electron `safeStorage` (`google-login`). Profile info and available quota stay in memory only while Dulo runs.
- **Optional Cloudflare R2 / S3-compatible storage (`src/s3.js`).** Bucket credentials are validated (`https:` required outside local loopback tests), stored encrypted via `safeStorage` (`s3-login`), and scrubbed from errors. Presigned `GET` URLs expire on the storage server itself.
- **Shared video player (`site/v/`).** The static player runs on GitHub Pages with a strict CSP, `referrer: strict-origin`, `noindex`, no cookies, and no tracking. Video IDs, expiry times, and presigned bucket URLs live in the URL fragment (`#...`), which browsers do not send to the GitHub Pages server.
- **Lossless MP4 trim.** Trimming cuts videos without re-encoding by copying packets and using MP4 edit lists, so compressed pre-roll frames outside the selected range can remain inside the file. Do not rely on lossless trim to redact sensitive content before sharing.

## Unsigned installers

`Dulo-Setup.exe`, `Dulo-arm64.dmg`, and `Dulo-x64.dmg` are not signed with a paid Microsoft Authenticode or Apple Developer ID certificate (`mac` builds use an ad-hoc signature and are not notarized). Download releases only from [GitHub Releases](https://github.com/Thanujgthub/dulo/releases) or build from source.
