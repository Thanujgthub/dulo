<div align="center">

<img src="site/pictures/hero.webp" alt="Dulo" width="160" />

# Dulo

**Show your screen and your face, explain it, send a link.**

A free, open-source screen recorder for Windows and Mac — no time limit, no watermark, no Dulo server.<br />
Record locally to MP4, or share a self-closing link from your own Google Drive or S3 bucket.

<a href="https://github.com/Thanujgthub/dulo/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/Thanujgthub/dulo?style=flat-square&amp;logo=github" /></a>
<a href="https://github.com/Thanujgthub/dulo/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/Thanujgthub/dulo?style=flat-square&amp;label=release&amp;color=2f7bf0" /></a>
<a href="#install"><img alt="Platform: Windows 10/11 and macOS 13+" src="https://img.shields.io/badge/platform-Windows%2010%2F11%20%7C%20macOS%2013%2B-0f172a?style=flat-square" /></a>
<a href="#architecture"><img alt="Stack: Electron, WebCodecs and MediaPipe" src="https://img.shields.io/badge/stack-Electron%20%7C%20WebCodecs%20%7C%20MediaPipe-2f7bf0?style=flat-square" /></a>
<a href="https://github.com/Thanujgthub/dulo/actions/workflows/test.yml"><img alt="Test CI" src="https://img.shields.io/github/actions/workflow/status/Thanujgthub/dulo/test.yml?style=flat-square&amp;label=test" /></a>
<a href="https://github.com/Thanujgthub/dulo/actions/workflows/pages.yml"><img alt="Pages" src="https://img.shields.io/github/actions/workflow/status/Thanujgthub/dulo/pages.yml?style=flat-square&amp;label=pages" /></a>
<a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-f4c430?style=flat-square" /></a>

<a href="https://github.com/Thanujgthub/dulo/releases/latest"><img alt="Download latest" src="https://img.shields.io/badge/Download%20latest-16A765?style=for-the-badge" height="40" /></a>
<a href="https://thanujgthub.github.io/dulo/#film"><img alt="Watch 1-min film" src="https://img.shields.io/badge/Watch%201--min%20film-0f172a?style=for-the-badge" height="40" /></a>
<a href="#install"><img alt="Get started" src="https://img.shields.io/badge/Get%20started-0f172a?style=for-the-badge" height="40" /></a>
<a href="docs/design.md"><img alt="How it works" src="https://img.shields.io/badge/How%20it%20works-0f172a?style=for-the-badge" height="40" /></a>

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/pictures/dulo-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/pictures/dulo-light.png" />
  <img src="docs/pictures/dulo-light.png" alt="Dulo before, during and after a recording: the studio window with the camera settings, the screen with ink on it and the floating bar, and the page a friend opens from the link." width="1000" />
</picture>

<sub>Before, during and after a recording. All pictures on this page show the real app with a drawn desktop and a drawn person in front of a pretend camera; the names and links in them are made up.</sub>

</div>

## What Dulo does

Hit record, explain what is on your screen with your face in the corner, trim the ends if you need to, and send a link that closes by itself.

- **Full studio window and floating bar.** Set up in a resizable Liquid Glass studio window with native Windows and macOS window controls, four selectable glass backgrounds (**Black** by default, **Aurora**, **Spatial**, and **Daylight** under **Settings → General**), a live preview, six built-in **Looks**, and five settings tabs — or switch to a compact floating bar that stays on top while you work.
- **Records what you pick.** Counts down (`Off`, `3 s`, `5 s`, `10 s`) and captures the whole screen, one window, a chosen area, or just your camera — with your microphone (`Less noise`, `Even out my voice`, `Clearer voice`) and computer sound, up to 4K at `30` or `60 fps`.
- **Steady camera, on-device backgrounds.** The camera opens like a shutter once exposure settles and your face is framed, then holds still while you talk and follows only when you move away. Blur or swap what is behind you locally on your GPU — no video leaves your computer for AI processing.
- **Smart zoom, screen ink, private notes and shortcuts.** Zooms in automatically on double-clicks and typing, draws over whole-screen recordings (pen, marker, arrow, box), keeps auto-scrolling speaker notes out of the video where supported, and optionally shows pressed shortcut combos (`Ctrl+C`, `Alt+Tab`) without ever capturing plain typing.
- **Crash-safe MP4 and lossless trim.** Writes a fragmented `.part.mp4` while recording so a crash costs at most two seconds, finalizes to a fast-start MP4 on Stop, and trims start/end right inside Dulo without re-encoding.
- **Self-closing links from your own storage.** Sign in with Google once (`drive.file` scope only) to share from a private `Dulo` folder in your own Drive for `1 hour`, `24 hours`, `7 days`, or `Never` — or connect your own Cloudflare R2 / S3-compatible bucket where presigned links expire on the server even while your computer is off.

No time limit, no watermark, no Dulo account, no Dulo server, no tracking.

**On this page:** [Showcases](#showcases) · [Comparison](#how-it-compares) · [Install](#install) · [Keys](#keys) · [Architecture](#architecture) · [Build it yourself](#build-it-yourself) · [Troubleshooting](#troubleshooting) · [Security](#security-and-privacy)

## Showcases

### 1. Full studio window, Looks & on-device AI camera backgrounds

<img src="docs/pictures/showcase-studio.png" alt="The Dulo studio window: a live preview of the screen with the face in a circle, the source chooser above it, and the Screen tab with six Looks, video backgrounds and video shapes." width="1000" />

See the exact frame before you press Record. Everything lives in five tabs beside the preview — **Screen**, **Camera**, **Sound**, **Zoom**, and **Recording** — with dark, light, and system themes.

- **Six built-in Looks, plus your own.** Switch in one click between **Plain**, **Silk**, **Night**, **Lake**, **Paper**, and **Phone**, or save, rename and remove up to 12 custom Looks covering video background, padding, rounded corners, shadow, aspect ratio (`Screen`, `16:9`, `4:3`, `1:1`, `4:5`, `9:16`), camera placement and zoom settings.
- **On-device camera backgrounds.** Switch **Behind you** between **Normal**, **Blur** (`10–100%`), **Room** (10 bundled rooms), **Wallpaper** (16 bundled wallpapers), **Colour**, or **Own picture** — all segmented and refined locally in WebGL2. Background passers-by are excluded so they do not bleed into your cutout.
- **Shape, framing and tone.** Pick **Circle**, **Square**, **Wide**, or **Tall** with adjustable corners, size (`120–480 px`), border ring, shadow, and drag-to-place positioning (plus **Smaller while zoomed in** so your face never covers what you point at). Tune **Closer** (`1.00×–2.50×`), **Light**, **Contrast**, **Warmth**, **Colour** (vividness), **Mirror**, and **1080p HD**.
- **Privacy-respecting camera light.** The camera indicator light turns on only while someone can see the picture — never while viewing finished videos, while Dulo is minimized, or while the computer is locked.

### 2. Compact floating bar, screen ink, smart zoom & private speaker notes

<img src="docs/pictures/showcase-recording.png" alt="A recording in progress: a pink circle and an arrow are drawn on the screen, the speaker is in a circle in the corner, and the compact floating bar shows the drawing tools, five colours, the time, pause and Stop." width="1000" />

Collapse the studio into a compact bar when you want your screen back. On Windows 10 (2004+) and Windows 11, both the bar and the shaped camera window stay excluded from screen capture so the recorder composites your face cleanly on top while zooming the screen underneath. On a Mac the bar stays on the screen and can be in the video. Hide it with Dulo's menu next to the clock; then Option+Shift+V, that menu, or opening Dulo again brings you back.

- **Screen ink while you talk.** Press `Alt+Shift+D` during a whole-screen recording to draw with **Pen** (`perfect-freehand` smoothing), translucent **Marker**, **Arrow**, and **Box** in five high-contrast colours (`Pink`, `Orange`, `Green`, `Blue`, `Violet`), with `Ctrl+Z` undo, **Clear**, and optional **Drawings fade away** after four seconds.
- **Smart zoom and pointer cues.** Zooms in (`1.8×` by default, configurable `1.2×–3.0×` at `Slow`, `Normal`, or `Fast`) after two nearby clicks or a click followed by typing, and pulls back out `2.5 s` after your last action (`1–8 s`). You can also trigger zoom on every click or only with `Alt+Shift+Z`, and toggle click rings or a pointer halo.
- **Pressed shortcuts, never typed text.** Switch on **Show shortcuts** (Windows) to display modifier combos like `Ctrl+C` or `Alt+Tab` briefly at the top or bottom of the video. Plain typing, AltGr characters, and Alt-code sequences are never read or shown.
- **Private auto-scrolling speaker notes.** Write up to 20,000 characters in a non-focusable floating window with adjustable text size (`16–48 px`) and reading speed (`0–240 wpm`, pauseable and wheel-scrollable). Where the OS supports content protection, notes never appear in the video; on systems that cannot hide overlays, Dulo only shows them in single-window or camera-only recordings.
- **Forgiving mid-take controls.** Pause and resume on one shared clock, mute your mic, hide your face, toggle full-frame face (`Alt+Shift+F`), **Start over** (preserving mute and hidden-face states), or **Throw away** (with confirmation positioned to prevent accidental double-clicks).

### 3. Lossless MP4 trim, auto-closing Drive/S3 links & online cinema viewer

<img src="docs/pictures/showcase-share-viewer.png" alt="Left, the finished video in Dulo with the strip to cut its start and end, its link and the time the link closes. Right, the online viewer a friend opens, with the same video and its player controls." width="1000" />

Every recording is saved straight to disk as a standard H.264/AAC MP4 (Opus audio on Windows N editions without AAC). Open **Videos** to watch, rename, trim, or share.

- **Lossless start/end trim.** Drag the start and end handles in Dulo's built-in player (`0.5×–2×` playback) to cut dead air off either end. Dulo stream-copies packets directly into a new fast-start MP4 beside the original — zero re-encoding and zero quality loss. The start moves to the nearest key frame (one every two seconds), and nothing from outside the chosen part stays in the new file. A video cut with Dulo 0.3.3 or older can still hold the cut-off part: cut it again from the original.
- **Links that close by themselves.** Only videos you create a link for leave your computer by default (switch on **Have the link ready sooner** if you want private background upload right after Stop, or **Make a link after every recording** to create and copy automatically). Pick **1 hour**, **24 hours**, **7 days**, or **Never**, and change the expiry or close any link early under **Videos**.
- **Your Drive or your bucket.** With Google Drive, Dulo creates a private `Dulo` folder and deletes expired videos automatically (waiting quietly in the tray and scheduling a `--sweep` check at login while timed links remain open). With **Settings → Own storage** (Cloudflare R2 or any S3-compatible bucket), SigV4 presigned URLs expire on the server even while your computer is off.
- **Clean online cinema viewer.** Links open on the static viewer at `https://thanujgthub.github.io/dulo/v/#...`. Recipients watch right in their browser with **zero download and zero account**, with `1× / 1.25× / 1.5× / 2×` speed, `Copy at M:SS` timestamp links (`&t=`), theater mode, picture-in-picture, and a live countdown during the final five minutes. The viewer stays distraction-free, with only one clean link back to the GitHub repository — no clutter or direct installer downloads on viewer pages.

## How it compares

| | Dulo | Loom Free | Screen Studio | Cap | OBS Studio |
|---|---|---|---|---|---|
| **Price & limits** | Free, no length or video cap, no watermark | Free tier: 5 min/video, 25 videos total, 720p cap, no downloads | Subscription ($9/mo billed yearly or $29/mo); no free tier | Free for personal local use (25 cloud links/mo, 5 min max); paid license for commercial desktop binaries or unlimited cloud | Free, no limits, no watermark |
| **License** | Open source (MIT) | Proprietary | Proprietary | Open source (AGPLv3 core, MIT crates; commercial desktop license for work) | Open source (GPLv2+) |
| **Platforms** | Windows 10/11, macOS 13+ | Windows, macOS, Chrome, iOS, Android | macOS 13.1+ only (no Windows) | macOS, Windows, Linux | Windows, macOS, Linux |
| **Account to record** | None | Required | Required | Optional locally; required for cloud links | None |
| **Where videos live** | Local MP4 + your own Google Drive or S3/R2 bucket | Loom's servers | Local files (+ optional paid cloud links) | Local files, Cap Cloud, or self-hosted S3/Docker | Local files (or live stream) |
| **Auto-closing browser links** | Built-in (`1 h`, `24 h`, `7 d`, or never); no viewer sign-in | Links stay until deleted | Optional cloud links (paid) | Cloud links (Cap Cloud or self-hosted) | No |
| **Smart zoom & screen ink** | Built-in smart zoom, click rings, screen ink, private speaker notes | Basic drawing; no auto smart zoom | Polished post-recording auto-zoom & cursor smoothing; no live ink | Built-in zoom & Studio timeline editor | Via third-party plugins only |
| **On-device AI camera & blur** | Built-in face-follow + GPU blur/rooms/wallpapers | Virtual backgrounds in desktop app | Camera framing & backgrounds | Camera layouts & backgrounds | Via third-party plugins only |
| **Editing / streaming** | Lossless start/end MP4 trim only | Cloud trim & AI summaries (mostly paid) | Full timeline editor & auto-captions | Studio timeline editor & AI captions (Pro) | Full multi-scene broadcast & streaming studio |

<sub>Verified as of late 2026 against public product docs and repositories. Plans and limits change — open an issue if anything here is out of date.</sub>

Choose **Loom** if your team wants hosted comments, transcripts and viewer analytics. Choose **Screen Studio** if you are on macOS and want cinema-grade post-recording cursor smoothing for product launches. Choose **Cap** if you want a full timeline editor, Linux support, or a self-hosted team video hub. Choose **OBS Studio** if you stream live or need multi-scene broadcast control. Choose **Dulo** if you want to record your screen and face, draw and smart-zoom as you talk, trim the ends losslessly, and share a timed link from your own Drive or bucket with zero subscription and zero vendor server.

## Install

Download the [latest release](https://github.com/Thanujgthub/dulo/releases/latest):

- **Windows 10 or 11 (x64):** [`Dulo-Setup.exe`](https://github.com/Thanujgthub/dulo/releases/latest/download/Dulo-Setup.exe) — per-user installer, never asks for administrator rights.
- **Mac with Apple silicon (M1 or later, macOS 13+):** [`Dulo-arm64.dmg`](https://github.com/Thanujgthub/dulo/releases/latest/download/Dulo-arm64.dmg)
- **Mac with Intel chip (macOS 13+):** [`Dulo-x64.dmg`](https://github.com/Thanujgthub/dulo/releases/latest/download/Dulo-x64.dmg)

### First start (unsigned builds)

Code-signing certificates from Microsoft and Apple cost money every year, and Dulo is free, so official releases are not signed (macOS builds use an ad-hoc signature without notarization). Your system asks you once per version:

- **Windows 10 / 11 (SmartScreen):** Run `Dulo-Setup.exe`. When Windows says *"Windows protected your PC"*, click **More info**, then **Run anyway**.
- **macOS 13+ (Gatekeeper):** Open the `.dmg` and drag **Dulo** to **Applications**. Open Dulo once; macOS blocks it — click **Done** (not *Move to Trash*). Open **System Settings → Privacy & Security**, scroll down, click **Open Anyway** (the button stays there for about an hour), click **Open Anyway** once more, and enter your password. Allow **Screen & System Audio Recording**, **Camera**, and **Microphone** when prompted, then restart Dulo so macOS activates screen recording.

> [!NOTE]
> **macOS hardware status:** Dulo is developed and tested on Windows 11. The Mac installers (`arm64` and `x64`) are built from the same code and launch-smoke-tested on GitHub's macOS runners, but have **not yet been tested on physical Mac hardware**. On macOS, computer sound also requires macOS 14.2 or later, and single-window recording has no smart zoom. If anything misbehaves on a real Mac, please [open an issue](https://github.com/Thanujgthub/dulo/issues/new/choose).

Recordings are saved in your Videos folder under `Dulo` by default (changeable in **Settings → General**).

## Keys

### Recording and drawing

| Shortcut | Action |
|---|---|
| `Alt+Shift+V` | Start and stop recording (works from any app) |
| `Alt+Shift+P` | Pause and resume |
| `Alt+Shift+Z` | Zoom in where the pointer is, and out again |
| `Alt+Shift+F` | Show your face full-frame, and small again |
| `Alt+Shift+H` | Hide your face, and show it again |
| `Alt+Shift+M` | Mute your microphone, and unmute it |
| `Alt+Shift+D` | Start or stop drawing on screen (whole-screen recordings) |
| `Ctrl+Z` | While drawing: undo the last stroke |
| `Esc` | Cancel countdown, stop drawing, or dismiss the throw-away prompt |

On macOS, `Alt` is `Option` (`⌥`) and `Ctrl` is `Command` (`⌘`). Every recording shortcut can be changed in **Settings → Shortcuts** (and `Ctrl+F` / `⌘F` searches Settings). macOS 15.0 and 15.1 blocked `Option+Shift` shortcuts (fixed in macOS 15.2); remap them in Settings if you run those versions.

### Online viewer (`site/v/`)

| Shortcut | Action |
|---|---|
| `Space` / `K` | Play or pause |
| `J` / `L` | Seek back or forward 10 s |
| `←` / `→` | Seek back or forward 5 s |
| `M` | Mute or unmute |
| `P` | Picture-in-picture (where supported) |
| `T` | Theater mode |
| `F` | Fullscreen (double-clicking the video also toggles fullscreen) |
| `?` | Open the keyboard shortcuts dialog |

## Architecture

Dulo is plain JavaScript on Electron with no frontend bundler, strict renderer sandboxing (`src/preload.cjs`), and zero backend servers.

```mermaid
flowchart LR
  subgraph capture["On-device capture & AI"]
    screen["Screen / Window / Area + Audio"]
    cam["Camera worker: 10 Hz BlazeFace + One Euro + WebGL2 joint-bilateral matting"]
    ptr["Koffi 60 Hz pointer & shortcut poller"]
  end
  subgraph encode["Local recording & lossless trim"]
    paint["WebGL2 painter + WebCodecs H.264 / AAC"]
    part["Crash-safe .part.mp4 on disk"]
    mp4["Mediabunny lossless remux & trim -> fast-start MP4"]
    paint --> part --> mp4
  end
  subgraph share["Zero-server sharing"]
    drive["Google Drive PKCE OAuth drive.file + ledger & --sweep"]
    s3["Optional R2 / S3 SigV4 presigned URL"]
    viewer["Static GitHub Pages viewer site/v/#..."]
    drive --> viewer
    s3 --> viewer
  end
  screen --> paint
  cam --> paint
  ptr --> paint
  mp4 --> drive
  mp4 --> s3
```

- **Local WebCodecs & `.part.mp4` recovery.** `src/recorder.js` composites screen, camera, click rings, pointer halo, and shortcut overlays via `src/painter.js` and `src/glass.js` (reusing one WebGL2 texture per stream to keep GPU memory flat). Before each take, Dulo probes hardware H.264 encoding (enabling `D3D12VideoEncodeAccelerator` on Windows 11 when needed, or falling back to CPU encoding), uses constant-quality rate control (`src/budget.js`) with 2-second keyframes, and writes a fragmented `.part.mp4`. On Stop — or on the next launch after a crash — `src/finalize.js` remuxes without re-encoding into a fast-start MP4 (`fastStart: 'in-memory'` up to 64 MiB, `'reserve'` above).
- **10 Hz BlazeFace + One Euro + WebGL2 joint-bilateral segmentation.** `src/look.js` runs MediaPipe BlazeFace (`assets/models/face.tflite`) at ~10 Hz (and every frame while gliding) while `src/follow.js` smooths each person with a One Euro filter and trimmed 5-sample width window. `src/blur.js` runs MediaPipe selfie segmentation (`assets/models/person.tflite`) on the GPU, refines the 256×256 confidence mask against full-resolution camera edges with a 5×5 joint-bilateral WebGL2 shader, removes background passers-by (`src/person.js`), and composites blur, colour, or room/wallpaper images with tone controls.
- **Lossless MP4 trim.** `cutVideo()` in `src/finalize.js` performs forced packet-copy trimming with Mediabunny, preserving original video and audio bitstreams into a new fast-start MP4 beside the source file.
- **Zero-server PKCE Drive & S3 SigV4 timed links.** `src/drive.js` authenticates in the system browser using OAuth 2.0 PKCE (`drive.file` only), uploads with adaptive chunks (`512 KiB → 8 MiB`) to an unshared `Dulo` folder, and enforces link deadlines through Drive file properties, a local `links-ledger.json`, tray wait, and a `--sweep` OS login check. Optional `src/s3.js` implements a zero-dependency AWS SigV4 client for Cloudflare R2 or S3-compatible buckets with presigned `GET` URLs up to 7 days. Viewer URLs place the file reference and expiry inside the `#` fragment so GitHub Pages never sees video IDs or presigned URLs.

Full module map and engineering rationale: [docs/design.md](docs/design.md).

## Build it yourself

You need [Node.js](https://nodejs.org) 22.12 or later (CI uses Node 24). There is no separate build step to run in development.

```bash
git clone https://github.com/Thanujgthub/dulo.git
cd dulo
npm install
npm start          # launch Dulo from source (keeps data in ./data)
npm test           # run the suite (records your real screen with simulated camera & mic)
npm run build      # package the installer for your OS into dist/
```

A build from source records, trims, and saves local MP4s right away. To enable link sharing in your own build, either add your own Google Desktop OAuth client as `src/google.json` (see [docs/google-setup.md](docs/google-setup.md)) or connect a Cloudflare R2 / S3 bucket under **Settings → Own storage**.

## Troubleshooting

| You see | Do |
|---|---|
| *"Windows protected your PC"* on Windows | Click **More info**, then **Run anyway** (unsigned build; once per version). |
| macOS refuses to open Dulo | Click **Done** (not *Move to Trash*), open **System Settings → Privacy & Security**, click **Open Anyway**, confirm with your password. |
| Black screen in recordings on macOS | Enable Dulo in **Privacy & Security → Screen & System Audio Recording**, then restart Dulo. |
| Black screen, no camera or no microphone on macOS after an update of Dulo | macOS can still show Dulo as allowed and refuse it all the same. In **Privacy & Security**, open **Screen & System Audio Recording** (and **Camera** and **Microphone** if they fail too), select Dulo, remove it from the list with the minus button (**−**), add it again, and restart Dulo. |
| Netflix or other streaming video looks black | Protected DRM video cannot be captured by the OS. |
| No computer sound, or no single-window zoom on macOS | Computer audio needs macOS 14.2+. macOS does not report pointer position inside one captured window, so zoom requires whole-screen or area capture. |
| `Option+Shift` keys do not work on macOS 15.0 or 15.1 | Apple blocked `Option+Shift` global shortcuts in those versions (fixed in 15.2). Pick other keys in **Settings → Shortcuts**. |
| *"Another app uses these keys"* | Reassign the shortcut in **Settings → Shortcuts**. |
| *"Background does not work"* on camera | Your graphics driver could not run WebGL2 segmentation. Switch **Behind you** to **Normal** in Camera settings. |
| Computer crashed or power cut mid-recording | Open Dulo again: any `.part.mp4` longer than two seconds is recovered and finalized into a normal MP4 automatically. |
| Timed Drive link still opens on Google after expiry | Google cannot auto-expire links on its own; Dulo deletes the file while running, waiting in the tray, or at login (`--sweep`). For server-enforced expiry while your computer is off, use **Settings → Own storage** (R2 / S3). |

## Security and privacy

- **Zero Dulo server, zero tracking.** There is no Dulo backend, no Dulo account, no ads, and no telemetry. MediaPipe is pinned to `@mediapipe/tasks-vision@0.10.35` (which sends no usage data to Google), and face tracking plus background matting happen entirely on your computer.
- **Private speaker notes & non-invasive input polling.** Speaker notes never leave your machine and stay excluded from recordings where the OS supports content protection. Smart zoom polls pointer state and input timestamps via Koffi rather than installing a global keyboard hook — Dulo never stores what you type, and **Show shortcuts** ignores plain typing, AltGr characters, and Alt-codes.
- **Scoped Google Drive access (`drive.file`).** Dulo requests only `https://www.googleapis.com/auth/drive.file`, so it can see and modify only the `Dulo` folder and files it creates itself, never the rest of your Drive. Refresh tokens and optional R2/S3 keys are stored encrypted with Electron `safeStorage`; account name, email, avatar, and free storage stay in RAM only while running.
- **Close Drive links before signing out.** If you sign out or uninstall Dulo with timed Google Drive links still open, the viewer page stops on time, but Dulo can no longer delete those videos from your Drive. Close active Drive links first (or remove them in Drive).
- **Said plainly.** Local settings (`settings.json`), saved looks, speaker notes, custom backgrounds, and saved MP4s are **not** encrypted by Dulo — anyone who can read your user account's files can read them. Shared Drive links allow anyone with the link to watch and download that file without signing in, and Google may show your name and email as the file owner. Official installers are unsigned (ad-hoc signed on Mac) because signing certificates cost money every year; packaged builds harden Electron with fuses (`runAsNode: false`, `onlyLoadAppFromAsar: true`, disabled `NODE_OPTIONS` and inspect flags) and sandboxed renderers.

Read the full model and how to report a security issue privately in [SECURITY.md](SECURITY.md), or see the web [privacy policy](https://thanujgthub.github.io/dulo/privacy.html).

## Documentation and community

| Read | For |
|---|---|
| [docs/design.md](docs/design.md) | How Dulo works inside, decisions, and module map |
| [docs/google-setup.md](docs/google-setup.md) | Setting up Google OAuth (`drive.file`) and the optional viewer API key |
| [CHANGELOG.md](CHANGELOG.md) | What changed in each release |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to build, test, and send a change |
| [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) | Community expectations |
| [SECURITY.md](SECURITY.md) | Security model and private vulnerability reporting |
| [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) | Third-party software, AI models, and asset licenses |

Found a bug or tried Dulo on a real Mac? [Open an issue](https://github.com/Thanujgthub/dulo/issues/new/choose).

## Star history

<a href="https://www.star-history.com/?repos=Thanujgthub%2Fdulo&amp;type=date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=Thanujgthub/dulo&amp;type=date&amp;theme=dark&amp;legend=top-left" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=Thanujgthub/dulo&amp;type=date&amp;legend=top-left" />
    <img alt="Star history of Dulo" src="https://api.star-history.com/chart?repos=Thanujgthub/dulo&amp;type=date&amp;legend=top-left" />
  </picture>
</a>

## License

[MIT](LICENSE). Dulo builds on Electron, Mediabunny, MediaPipe Tasks Vision (`0.10.35`), Koffi, perfect-freehand, Phosphor Icons, Radix Colors, and CC0 room and landscape photographs from Poly Haven — see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [assets/licenses/backgrounds.txt](assets/licenses/backgrounds.txt).
