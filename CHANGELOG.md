# Changelog

## 0.3.4 (2027-01-02)

### Fixed
- On a Mac the recording bar stays on the screen while you record. Dulo's menu next to the clock can hide it, and brings it back.
- The Dulo logo at the top of the window opens **Record**.
- A cut video no longer keeps the cut-off part inside the file. The start of a cut moves to the nearest key frame. Videos cut with an older Dulo still hold what was cut off: cut them again from the original.
- After **Resume** and after the countdown, the video shows what is on the screen now and not an older picture.
- Disk errors are told: when a recording cannot be written or saved, Dulo says so.
- Links close on time again after Google ended the sign-in and you signed in again. Dulo says when it needs that sign-in.
- The light looks are readable: words, chosen buttons and the red of **Record** and **Stop** have enough contrast.
- **Delete video** on the page of a video asks first.
- Other small repairs in the studio window, the floating bar, Settings, shortcuts and the guide.

### Changed
- New pictures and a new one-minute film in the README and on the website, made from the app as it is now, with the new logo. The website and the page of a shared video have the colours of the app.

## 0.3.3 (2027-01-02)

### Changed
- New geometric Liquid Glass brand icon (**Frame & Presence** — an open rounded screen frame cradling a suspended cyan presenter orb on satin dark titanium), rendered via WebGL2 shaders and updated across app icons, Windows `.ico`, macOS `build/icon.png` / tray template, welcome screen, and site cards.
- Apple-inspired Liquid Glass UI across studio, settings, video viewer, spotlight guide, and floating bar while preserving native Windows (`Minimize`, `Maximize`, `Close`) and macOS traffic-light window controls.

### Added
- Four selectable **Glass background** presets under **Settings → General** (`glass`: **Black** by default, plus **Aurora**, **Spatial**, and **Daylight**).

## 0.3.2 (2026-12-30)

### Added
- In-place 6-step Home Page spotlight guide (`src/tour.js`, `src/tour.css`) highlighting the main `Record` page buttons (`What to record`, `Camera, mic & computer sound`, `Looks, zoom & speaker notes`, `Countdown & Record`, `Floating bar`, and `Videos & temporary links`) with a compact callout box explaining what each does, `Back` / `Next` / `Done`, and `×` / `Esc` close.
- Automatic launch after first-start setup (`welcome: 'tour'`, resuming if closed before finishing) and a **Guide** button in the top title bar (`src/panel.html`, `src/panel.js`) to replay it anytime without altering settings.

## 0.3.1 (2026-12-30)

### Changed
- Shared video player (`site/v/`): cinema controls (`1×`–`2×` playback speed, timeline scrub tooltip, 10 s back/forward, volume slider, Picture-in-Picture, theater mode, keyboard shortcuts dialog `?`, `Copy at M:SS` timestamp links, and live closing-soon countdown) with zero clutter and a single clean **Get Dulo on GitHub** link in the header (no direct installer downloads or promotional cards on viewer pages).
- Privacy page (`site/privacy.html`): clarified viewer Google Drive API streaming, opt-in shortcut overlays, S3/R2 `Never` public URLs, and static GitHub repository linking.
- Open-source documentation: refreshed `README.md` with current 0.3.1 captures and added `THIRD_PARTY_NOTICES.md`, `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `CHANGELOG.md`, and GitHub issue/PR templates; bundled `THIRD_PARTY_NOTICES.md` in packaged builds.
- CI workflows: added release tag/version match check (`release.yml`) and clarified the no-key `Pages` summary (`pages.yml`).

### Fixed
- Prevented folder switches from targeting a same-named previous recording (`src/main.js`), rejected non-file directory/symlink entries in video actions and recovery (`src/main.js`, `src/finalize.js`), avoided orphaned private preuploads when `after: 'stay'` is set without `autoLink` (`src/main.js`), and disconnected Google Drive credentials when switching to S3/R2 (`src/main.js`).
- Prevented paused video frames/shortcuts from leaking on resume, surfaced disk-write errors during `stop()`, rounded scaled video bitrates to integers for WebCodecs compatibility, and cleaned up microphone streams on partial `AudioContext` setup failure (`src/recorder.js`, `src/budget.js`, `src/hear.js`).
- Fixed unique `.tmp` staging filenames and floating-point `0.5 s` cut tolerance (`src/finalize.js`), guarded unpublished Drive link deadline changes during sweeps and cleared stale account maps on token loss (`src/links.js`), retried S3 `DELETE` with rollback on `move()`, and verified object completion via `HEAD` after `404` on multipart completion (`src/s3.js`).
- Guarded custom background bitmap resizes by generation (`src/camera.js`), validated saved Look objects strictly (`src/settings.js`), fixed custom Look rename/delete interaction (`src/kit.css`, `src/kit.js`), preserved `displayId` when picking an area from the floating bar (`src/studio.js`), clipped long Studio footer tips cleanly (`src/studio.css`), improved Settings search keywords and Windows shortcut `aria-label` text (`src/pages.js`), blocked view/search shortcuts behind open modal dialogs (`src/panel.js`, `src/pages.js`), stopped idle Speaker Notes animation frames and cleared window names on close (`src/notes.js`), fixed viewer deadline checks during loading / timestamp announcements / high-contrast scheme (`site/v/`), and improved cross-platform test compatibility (`test/`).

## 0.3.0 (2026-12-30)

Tagged `v0.3.0` (`b33b458`, `46b54c0`).

### Added
- Full resizable studio window alongside the compact always-on-top floating bar, with live preview, source chooser (whole screen, one window, chosen area, or camera only), searchable settings, and a three-step first-start flow.
- Six built-in video Looks plus saving, renaming, and deleting up to 12 custom Looks (`looks`), along with video backgrounds (wallpapers, solid colours, custom images), padding, rounded corners, shadow, and aspect ratios (`screen`, `16:9`, `4:3`, `1:1`, `4:5`, `9:16`).
- On-device MediaPipe camera pipeline (`@mediapipe/tasks-vision@0.10.35`, `face.tflite`, `person.tflite`): face-following with One Euro filtering, shutter iris opening, GPU segmentation and edge refinement, adjustable blur, room and wallpaper backgrounds, four camera shapes (`circle`, `square`, `wide`, `tall`), ring/shadow, and tone controls (framing closer, light, contrast, warmth, vividness, 1080p HD, mirror).
- Recording and post-recording tools: Mediabunny MP4 capture (`H.264` + `AAC`/`Opus`, `keyFrameInterval: 2`, `D3D12VideoEncodeAccelerator` fallback, fragmented `.part.mp4` crash recovery, fast-start finalization), 30/60 fps, quality presets, and in-app video rename and lossless start/end trim.
- Presenter tools: smart zoom (double clicks/typing, every click, or shortcut), pointer halo, click rings, screen drawing (`pen`, `marker`, `arrow`, `box` via `perfect-freehand`, optional fade), private auto-scrolling speaker notes window, and optional pressed-shortcut overlay (`showKeys`).
- Expiring link sharing: Google Drive `drive.file` PKCE sign-in (automatic unshared `Dulo` folder, adaptive chunks, local `links-ledger.json` cleanup with tray hold and `--sweep` login check, optional `preupload` and `autoLink`), optional user-owned Cloudflare R2 / S3-compatible bucket (`src/s3.js`), static GitHub Pages player (`site/v/`), and homepage (`site/`).
- Automated test suite (`npm test`), GitHub Actions CI (`test.yml`, `pages.yml`, `release.yml`), and Windows NSIS (`Dulo-Setup.exe`) and macOS DMG (`Dulo-arm64.dmg`, `Dulo-x64.dmg`) packaging via `electron-builder`.

### Fixed
- Fixed landscape phone layout in the shared video player (`site/v/player.css`) and CI headless draw test (`test/draw.test.js`, `46b54c0`).

## 0.2.0 and 0.1.0

Repository git history begins at `22fc7a4` (2026-12-27, initial commit) and squashes pre-`0.3.0` work into `b33b458` (`Dulo 0.3.0`, 2026-12-30), so separate commits and release tags for `0.1.0` and `0.2.0` are not present in `git log`.

Legacy settings migration in `src/settings.js` (`modern()`) and comments in `src/camera.js` document earlier pre-`0.3.0` behaviour:
- **0.2.0:** earlier `recorder.js` camera settings interface, boolean background `blur`, `s` / `m` / `l` `faceSize` presets (migrated to pixel sizes), single `zoom` toggle controlling click rings, `links` welcome step, and automatic `preupload` before opt-in control.
- **0.1.0:** initial prototype predating the squashed `0.3.0` repository history.
