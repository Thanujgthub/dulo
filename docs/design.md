# How Dulo works

## Why

People who explain things to friends with their screen and their face in the corner run into paid limits. Dulo does that one job for free, for anyone, with no editing step.

What would make it a failure:

- A lost recording.
- A link that asks the friend to sign in.
- Any cost to the project that grows with the number of users.

Not goals: editing, comments, viewer statistics, and hosting other people's videos.

## Decisions

| Part | Picked | Not picked, and why |
|---|---|---|
| App | Electron, plain JavaScript, no build step | **Tauri or native code:** a smaller app, but separate capture code for each system. **A browser extension:** records and draws only inside the browser. |
| Finding the face, blurring the room | MediaPipe, on the computer itself | **A service on the internet:** costs money, and the camera would leave the computer. **MediaPipe 1.x:** sends usage data to Google, so the version is pinned to 0.10.35. |
| Clicks and typing, for the zoom | Asking the system 60 times a second, through Koffi | **A hook into all input:** the usual library is LGPL, slows the mouse down when Dulo is busy, and could read what is typed. |
| Links | The user's own Google Drive (`drive.file` access only) and a static player page | **Our own server:** someone pays for everyone's storage and must police uploads. **Free file hosts:** their terms forbid this use. **A tunnel from the laptop:** the link dies when the laptop sleeps. |
| Licence | MIT, all code new | Other open recorders are AGPL or GPL, so nothing is copied from them. |

## The parts

| File | What it does |
|---|---|
| `src/main.js` | Windows, keys, files on the disk. Everything the pages may ask for is in `api`. |
| `src/windows.js` | How large each window is, and where it goes. |
| `src/panel.*` | The page of the main window. It hosts Record, Videos, one video, Settings, and the first start, and owns the live camera and ear. |
| `src/studio.*` | The Record view: source chooser, live preview, five settings tabs, and Looks. |
| `src/preview.js` | Draws the live studio preview using the same layout, background, shape and framing math as recordings. |
| `src/kit.*`, `src/groups.js`, `src/settings.js` | Shared interface controls, setting definitions and bounds, and grouping across Record and Settings. |
| `src/bar.*` | The compact floating bar mode and recording lifecycle, from countdown to finished video. |
| `src/notes.*` | Private floating speaker notes window (always on top, non-focusable, content-protected where supported, auto-scrolling with pause). |
| `src/pages.*`, `src/hear.js`, `src/keys.js` | The first start flow, microphone level meter, and shortcut reading/display. |
| `src/share.*`, `src/shelf.js`, `src/film.js`, `src/account.js`, `src/words.js` | Video list, single-video player with rename and start/end trim, Google account popover/sign-in, and date/size formatting. |
| `src/countdown.*`, `src/iris.js` | 3, 2, 1, and the shutter of the camera picture. |
| `src/recorder.js`, `src/budget.js` | Turns screen, face, voice and computer sound into one MP4, keeping constant quality within a data budget. |
| `src/painter.js`, `src/glass.js`, `src/zoom.js` | Draw one picture of the video (including backgrounds, padding, corners, shadow and aspect ratio), reuse a single WebGL2 texture per stream (explicitly closed via `glass.close()`), and decide which part of the screen it shows. |
| `src/pointer.js` | Tells where the mouse is, and when there was a click or a key. |
| `src/camera.js`, `src/devices.js`, `src/face.css` | Opens the camera once (1080p when `faceHd` is enabled), manages the shaped overlay window, ring, shadow and live previews. |
| `src/scene.js`, `src/shapes.js`, `src/backgrounds.js`, `src/pictures.js` | Camera tone/background parameters, four shape geometries (`circle`, `square`, `wide`, `tall`), bundled wallpapers/rooms, and cached user background pictures. |
| `src/follow.js` | Decides which part of the camera picture to show. |
| `src/look.js`, `src/blur.js`, `src/person.js` | Workers that find faces and run GPU-accelerated segmentation/matting, edge refinement, blur, solid colour and image backgrounds with tone controls. |
| `src/draw.*` | The clear window you draw on. |
| `src/finalize.js` | Makes a normal MP4 out of a finished or interrupted recording. |
| `src/links.js`, `src/drive.js` | Links: signing in, uploading, deleting when the time is up. |
| `src/s3.js` | Zero-dependency AWS SigV4 client for optional user-owned Cloudflare R2 / S3-compatible buckets with presigned `GET` URLs. |
| `site/index.html` | The home page with the download buttons. The folder `site/` is online through GitHub Pages. |
| `site/v/` | The page on which a friend watches. |

The pages run sandboxed and talk to the main process only through `window.dulo`, see `src/preload.cjs`.

## The interface

- It is dark by default (with light and system appearance options) and quiet, so that the picture is the brightest thing in it. White means on, or chosen. Every view has one white button: the next step. Red is only for recording and stopping. All colours, sizes and times are at the top of `kit.css`.
- **Two modes:** a full resizable studio window (Record, Videos, single video player/trimmer, searchable Settings) and a compact always-on-top floating bar mode that stays out of recordings where supported.
- **The first start** has three steps (sign-in, camera/microphone/behind-you, and on a Mac the screen permission). Each can be skipped. The camera and the microphone are off until the person turns them on. Dulo remembers the step (`settings.welcome`), and Settings can show it again.
- **What is wrong is said where it is,** with the button that repairs it, and the message goes away by itself when all is well again.
- **Motion** answers something the person did, and takes a quarter of a second at most. Nothing moves by itself, apart from the clock and the level of the microphone. Who has asked the system for less motion gets fades only.
- Everything works with the keyboard: Tab, the arrow keys, Enter, and Esc to go back.

## Recording

- **The countdown** is not lost time: screen, camera and microphone open meanwhile, and the video encoder is tried out.
- **The face:** Windows keeps the round window and the bar out of the recording (Windows 10 from version 2004 on). The recorder draws the face itself, where the round window is, or in the nearest corner when one window is recorded. So the zoom moves the screen and not the face, and the face can fill the picture. Where the system cannot do that, on a Mac for example, a recording of the whole screen simply films the round window. The bar stays on the screen there too and can be in the video. Dulo's menu next to the clock hides it; then Option+Shift+V, that menu, or opening Dulo again brings the person back.
- **Drawing** is a clear window over the whole screen, which is filmed like everything else there. A recording of one window cannot see it, so there is no drawing then.
- H.264 and AAC in MP4 (Opus where Windows has no AAC), up to 30 or 60 pictures a second, at the screen's own resolution up to 4K, or up to what the chip of a Mac takes, which is enough for a 16-inch MacBook Pro. For a screen that stands upright or a chosen aspect ratio (`16:9`, `4:3`, `1:1`, `4:5`, `9:16`), dimensions stay even. `recorder.js` uses `keyFrameInterval: 2` seconds for faster byte-range seeking.
- **Smooth:** the video gets one picture for each new one of the screen. Only while the screen stands still or the face fills the picture, the camera sets the pace. When both did, every seventh picture was one that had been there before.
- **Steady memory and colours:** `src/glass.js` reuses a single WebGL texture per video stream (keeping graphics memory flat instead of growing past a gigabyte), and every frame goes through `src/painter.js` so colours never shift when click rings or zoom appear.
- **On a busy computer** all of Dulo goes first while it records, as Chromium's graphics process always does (Windows; a Mac lets only administrators ask for that). While another program was being built, 27 pictures a second got through instead of 20.
- **The encoder:** the graphics chip does it with a fraction of the work, but not every driver is up to it. So Dulo encodes one picture with it before each recording, and uses the processor when that fails. On some computers with Windows 11, Chromium only offers the chip in a newer way (`D3D12VideoEncodeAccelerator`). Dulo notes that and switches it on at its next start. There, every picture gets the same quality instead of the same amount of data: a new page is sharp at once, and files are about half as big. `budget.js` only makes pictures coarser while a film on the screen would fill the disk.
- Picture and sound share one clock, which stands still during a pause. Sound arrives sooner than the picture, so it waits a little. The times are measured, see `screenLate` and `faceLate` in `src/recorder.js`.
- **The voice comes too late instead.** So that the speakers are not heard twice, Chromium (Windows 11, macOS 14.2 and later) takes their sound out of the microphone, and for that it keeps the voice for 0.17 seconds. Dulo puts all sound 0.1 seconds earlier (`EARLY`) and lets the rest wait. After a pause or a mute, the microphone opens those 0.17 seconds later: what comes until then was said before.
- **Without speakers,** or when they go away in the middle, Chromium stops everything that has to do with sound, the microphone too. `outliveSpeakers()` in `devices.js` lets a timer drive it then. Not from the start: on a busy computer the timer comes too late, and pieces of the voice get lost.
- That clock starts when the video encoder delivers its first picture, after one second at the latest. On a busy computer the encoder can take seconds to get going, and what the screen shows meanwhile would be lost.
- While recording, the file is a fragmented MP4 named `….part.mp4`. It stays playable up to its last second whatever happens. After Stop, `finalize.js` copies it, without encoding it again, into a normal MP4 with its index at the front: it uses `fastStart: 'in-memory'` for recordings `<= 64 MiB` (tight `moov` placement with zero `free`-box bloat) and falls back to `fastStart: 'reserve'` above 64 MiB. If that fails, the recorded file is kept as it is.
- At its start, Dulo finishes every `.part.mp4` that a crash has left behind. One that never got its first piece, which comes after two seconds, goes.
- Something that is missing (no camera, a microphone another app holds, sound that stops coming) never stops a recording. The bar says so when nobody can be heard, and the panel says afterwards what is not in the video, and why.
- **When the graphics chip stops answering** in the middle of a recording, Dulo ends it after five seconds, keeps what is there, and uses the processor from then on.
- **Throwing away** always asks first, and the question comes up where a double click cannot answer it. **Start over** keeps the microphone muted and the face hidden, if they were.
- **A locked computer:** Chromium ends every capture of the screen then, for good. So Dulo stops, saves, and says why. When the computer goes to sleep, it only pauses.

## The camera

- **The start:** the shutter stays closed until the light is steady and the view is on the person, for two and a half seconds at most. Then it opens, once, on a picture that is right. Cameras begin with dark pictures, and looking for the face in the open was what made the picture jump before. The last view is kept for a minute, for the next start.
- **The light of the camera is on exactly as long as somebody can see the picture:** not on the finished video, not while Dulo is minimized, and not while the computer is locked.
- **Holding still** matters more than being exactly in the middle. Who sits in front of the camera sees no movement at all. On a busy computer `follow.js` counts only the time in which it has really looked, or it would think that the person has gone.
- **Closing:** `stop()` in `devices.js` ends a camera or a screen right after a picture has come. One that is on its way gets lost otherwise, Chromium goes on counting it, and the next one stands still.
- `look.js` looks for the face about ten times a second (and in every picture of the camera while the view moves), alternating a tight look around the person in front with looks across the whole frame and its three full-height squares, plus closer looks at anyone who appears nearer. `follow.js` tracks each person with their own One Euro filter: it ignores small movements, starts when the face is on its way out, goes ahead at the speed of the face, and stops without swinging back.
- It picks the largest face (preferring the middle on near ties) and keeps them even if they look away or are missed for a moment. Somebody clearly nearer only takes over after staying put for a moment (so passers-by do not pull the view away); somebody further back only takes over after the front person has been gone for long. After two seconds without the front person, it slowly shows the whole picture.
- What the model takes for a face can be a lamp or a pattern. So `follow.js` remembers how sure the model has ever been of each face, and one it never was sure about gives way to a face that is sure and about as near. Somebody who was seen well once stays, even when they turn away. A size is the mean of the last five measurements without the smallest and the largest.
- `blur.js` cuts out the person on the GPU using the MediaPipe segmentation mask refined against the camera picture itself (joint bilateral filter), with `person.js` and `follow.js` excluding people behind the one in front. It applies background blur (strength 10–100), solid colour, or un-mirrored room/wallpaper/own images, plus framing zoom and natural light, contrast, warmth and vividness adjustments. While a new background is not ready, or when the worker fails, nothing is shown — never the real room.
- Both read the bytes of the camera themselves (`eyes.js`), because shrinking a picture with a canvas takes longer than finding the face in it.

## The zoom

- It moves closer (1.8 times) after two clicks close together, or a click followed by typing, and out again 2.5 seconds after the last of them. One click alone does nothing, or watching gets restless.
- Pointing at things in the closer part keeps it there. A pointer that leaves the middle of it takes the view along, but does not keep it.
- `pointer.js` only learns that a key went down, never which one, and stores nothing.

## Links

- The link is `https://thanujgthub.github.io/dulo/v/#ID.END.MADE` (or `#s3.<base64url>.<end>.<made>` in S3 mode): the ID of the file on Google Drive (or the presigned URL in base64url), the time at which the link closes (0 for never), and the time it was made, in seconds since 1970 in base 36. The part after `#` is not sent to the server that hosts the page.
- **Have the link ready sooner** (`settings.preupload`) is **off by default**: only videos you create a link for leave your computer. If switched on, every finished video starts uploading to Google Drive in private right away so the link is ready when a time is picked. Without a time, a private copy is deleted when the next recording starts, when Dulo closes/hides to the tray, on sign-out, or after a day at the latest.
- `drive.js` caches the lookup of an unshared `Dulo` folder (created automatically on first upload so private uploads never inherit permissions from a shared folder) and uses adaptive chunk sizing (`512 KiB -> 8 MiB`) so slow connections report progress early and fast ones reach full speed. Google hands out the ID before the upload, so the link can be sent at once while the page waits until the video is there.
- Dulo shows your Google account name, email address, picture and available Drive storage in memory while running (behind the account button and in **Settings, Google Drive and links**). Signing out drops any private unlinked copy first, revokes the token with Google (warning if Google could not be reached), and reminds you that active Drive links can no longer be auto-closed after sign-out.
- Picking a time (1 hour, 24 hours, 7 days, or never) lets "anyone with the link" read the file. The time can be changed later, and the link closed at once, on the page of the video. Google cannot end such a link by itself. Dulo writes the end into the file's properties, records open timed links in a local `links-ledger.json` cleanup ledger, and deletes the file when due. When Dulo is closed with timed Drive links open, it waits in the tray and then quits; a packaged app also registers a `--sweep` OS login-item cleanup check while timed Drive links remain open. What it missed while off, it sweeps at login, at the next start, or when the computer wakes up. The page stops at that time in any case.
- The sign-in uses the system's browser with PKCE. The refresh token is stored encrypted (`safeStorage`) in Dulo's data folder and cached in RAM for the running session.
- **Optional Cloudflare R2 / S3-compatible mode** (`src/s3.js`): users can connect their own bucket instead of Google Drive. Viewer URLs use `#s3.<base64url>.<end>.<made>` with a SigV4 presigned `GET` URL whose expiry (up to 7 days) is enforced cryptographically by the server itself, so no tray hold or login cleanup is needed.
- **Player (`site/v/`):** plays Google Drive files through Google's API with a site-restricted key (`GOOGLE_KEY`) and plays S3 presigned URLs directly. Without a key (or when the API refuses playback), it falls back to Google's embedded iframe player (losing custom controls, speed, timestamp copy, download, upload-wait, and metadata-based expiry refresh, while link-encoded expiry and its countdown remain enforced). For Drive links, the page checks Google's metadata first, shows only videos, and includes a `Report abuse` link. Keyed/direct playback provides `1× / 1.25× / 1.5× / 2×` speed (saved locally), keyboard shortcuts (`Space`/`K` play or pause, `J`/`L` ±10 s, left/right arrows ±5 s, `M` mute, `P` picture-in-picture, `T` theater mode, `F` fullscreen, `?` shortcut list), `&t=<seconds>` timestamp links with `Copy at M:SS`, a live closing-soon countdown under 5 minutes, and a single clean link to the GitHub repository (zero direct installer downloads or promotional clutter on viewer pages).

Setting Google Drive up: [google-setup.md](google-setup.md).

## Tests

`npm test` drives the real app and the real page. The camera and microphone are simulated by Chromium, Google by `test/fake-google.js`. `test/recording.test.js` and `test/app.test.js` need a computer with a real screen, so GitHub's machines leave them out, unless you ask for them: **Actions**, **Test**, **Run workflow**. That also shows how far recording works on a Mac when you have none.

`test/start.test.js` starts the app and closes it. Before a release, GitHub does this with the finished app on Windows and on a Mac.
