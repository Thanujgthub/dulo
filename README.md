<p align="center"><img src="site/pictures/hero.webp" width="220" alt=""></p>
<h1 align="center">Dulo</h1>
<p align="center">Show your screen and your face, explain it, send a link.<br>A free, open-source screen recorder for Windows and Mac.</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/pictures/dulo-dark.png">
    <img src="docs/pictures/dulo-light.png" alt="Dulo before, during and after a recording">
  </picture>
</p>

<p align="center"><a href="https://thanujgthub.github.io/dulo/#film">See it in one minute</a></p>

## What it does

- **Full studio window and floating bar.** Open Dulo in a resizable full window with a live preview and every setting beside it, or switch to the compact floating bar that stays on top while you work.
- **Counts 3, 2, 1** and records the whole screen, one window, a chosen area, or just your camera, with your face, your voice and the sound of the computer. You choose what goes in, and see it before you start.
- **Shows you well from the first moment.** The camera picture opens like a shutter when the light is right and your face is in the middle, and then it holds still. Only when you really move away, it comes along.
- **Camera backgrounds, shapes and picture controls.** Switch behind you between **Normal**, **Blur** (adjustable strength), **Room**, **Wallpaper**, **Colour**, or **Own picture** — all on your computer. Adjust framing closer, light, contrast, warmth, vividness, mirror, 1080p HD, camera shape (circle, rounded square, wide, tall), ring and shadow.
- **Video looks and framing.** Choose from six ready-made **Looks** or save, rename and remove your own. Set video backgrounds (wallpapers, colours, own pictures), padding, rounded corners, shadow, aspect ratio (16:9, 4:3, 1:1, 4:5, 9:16), resolution, frame rate (30 or 60 fps) and quality.
- **Zooms in** where you click and type, and shows your clicks. One key fills the picture with your face, and one more brings the screen back.
- **Draws** on the screen while you record it: pen, marker, arrow, box.
- **Speaker notes and pressed shortcuts.** Keep private, auto-scrolling speaker notes in a quiet floating window that never takes focus and stays out of recordings where supported, and optionally show shortcut key combinations (like `Ctrl+C` or `Alt+Tab` — never plain typed text) briefly in the video.
- **Forgives.** While you record, you can pause, mute yourself, hide your face, start over, or throw it all away. Afterwards, rename a video or trim its start and end right inside Dulo.
- **Sends a link that closes by itself** after 1 hour, 24 hours or 7 days, or never. Click **Sign in with Google** once and Dulo creates a private `Dulo` folder in your own Google Drive automatically. Only the videos you make a link for leave your computer by default (you can switch on **Have the link ready sooner** in Settings if you want new recordings uploaded privately right after Stop). Your friend watches in any browser, without signing in. Under **Videos** you find every video with its link, and can change the time or close the link at once. Experts can use their own Cloudflare R2 or S3 bucket instead (**Settings, Google Drive and links**), where links close on the server even while the computer is off.
- No time limit, no watermark, no sign-up, no server of ours, no tracking. Finding your face and changing your background happen on your computer.

## Install

Download Dulo for [Windows](https://github.com/Thanujgthub/dulo/releases/latest/download/Dulo-Setup.exe), for a [Mac with an Apple chip](https://github.com/Thanujgthub/dulo/releases/latest/download/Dulo-arm64.dmg) (M1 or later) or for a [Mac with an Intel chip](https://github.com/Thanujgthub/dulo/releases/latest/download/Dulo-x64.dmg).

Dulo is not signed by Microsoft or Apple, because that costs money every year. So your computer asks the first time:

- **Windows 10 or 11** says "Windows protected your PC". Click **More info**, then **Run anyway**.
- **macOS 13 or later:** open the downloaded file and drag Dulo to **Applications**. Open Dulo there. macOS refuses: click **Done**, not Move to Trash. Then open **System Settings, Privacy & Security**, scroll down and click **Open Anyway** (the button is there for about an hour), click **Open Anyway** once more and enter your password. Then allow the screen, camera and microphone when macOS asks.

Dulo is made and tested on Windows 11. The Mac version is built from the same code but has not been tried on a real Mac yet. If something does not work there, please [tell us](https://github.com/Thanujgthub/dulo/issues).

## Keys

| | |
|---|---|
| `Alt+Shift+V` | Start and stop the video, from any app |
| `Alt+Shift+P` | Pause and resume |
| `Alt+Shift+Z` | Zoom in where the mouse is, and out again |
| `Alt+Shift+F` | Show your face big, and small again |
| `Alt+Shift+H` | Hide your face, and show it again |
| `Alt+Shift+M` | Mute your microphone, and turn it on again |
| `Alt+Shift+D` | Draw, or stop drawing (when you record the whole screen) |
| `Ctrl+Z` | While drawing: take back the last stroke |
| `Esc` | During the countdown: cancel. While drawing: stop drawing |

On a Mac, `Alt` is the Option key and `Ctrl` is Command. All shortcuts can be changed in **Settings**. macOS 15.0 and 15.1 blocked Option+Shift shortcuts (fixed in macOS 15.2); if you use one of those versions, choose other keys there.

## Good to know

- **Nothing gets lost.** The video is written to the disk while you record. If Dulo or the computer crashes, the video is there the next time Dulo starts, up to its last two seconds.
- **When a link closes,** the player page stops, and with Google Drive Dulo deletes the video from your Drive. Google cannot do this by itself. So if you close Dulo with timed links open, it waits in the tray (as a small icon near the clock) and also schedules a silent cleanup check at login while timed links remain open. If the computer is off when a link ends, Dulo cleans it up at login or at its next start. To sign out, open your account button at the top or **Settings, Google Drive and links**. Close active Drive links before signing out or removing Dulo, because after sign-out Dulo can no longer delete those videos from your Drive.
- **The bar with Pause and Stop** is not in the video. On a Mac that records the whole screen, a menu next to the clock takes its place.
- **On a Mac,** computer sound needs macOS 14.2 or later, and there is no zoom when you record one window.
- **Films from Netflix and similar services** often stay black in a recording. They are protected.

## Build it yourself

You need [Node.js](https://nodejs.org) 22.12 or later.

```
npm install
npm start          run it
npm test           run the tests; they record your real screen, with a simulated camera and microphone
npm run build      make the installer for your system, in dist/
```

A copy you build yourself offers no links until you give it your own Google client (see [docs/google-setup.md](docs/google-setup.md)) or your own bucket. For a bucket, open **Settings, Google Drive and links**. How Dulo works inside is in [docs/design.md](docs/design.md).

## Licence

[MIT](LICENSE). Dulo stands on the work of others: [Electron](https://github.com/electron/electron) (MIT), [Mediabunny](https://github.com/Vanilagy/mediabunny) (MPL-2.0), [MediaPipe](https://github.com/google-ai-edge/mediapipe) (Apache-2.0), [Koffi](https://github.com/Koromix/koffi) (MIT), [perfect-freehand](https://github.com/steveruizok/perfect-freehand) (MIT), [Phosphor](https://github.com/phosphor-icons/core) icons (MIT) and [Radix Colors](https://github.com/radix-ui/colors) (MIT).
