# Contributing to Dulo

Bug reports, Mac compatibility reports, and small focused pull requests are welcome. For a larger change, open an issue first. Report security problems through [private vulnerability reporting](SECURITY.md), never in a public issue. Everyone follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## You need

- [Node.js](https://nodejs.org) 22.12 or later (CI runs Node 24)
- Windows 10 or 11, or macOS 13 or later

## Run, test, and build

```sh
npm install
npm start          # run Dulo from source
npm test           # run the full test suite (records your real screen with simulated camera/mic)
npm run build      # build the installer for your system in dist/
```

On CI (`test.yml`), headless unit and browser suites run automatically, while screen-capture suites (`test/windows.test.js`, `test/recording.test.js`, `test/app.test.js`, `test/camera.test.js`, `test/settings.test.js`, `test/extras.test.js`) run locally via `npm test` or via manual workflow dispatch.

Source builds do not include a Google OAuth client (`src/google.json`). Local copies still record, save, trim, and support your own Cloudflare R2 / S3-compatible bucket in **Settings, Own storage**; to enable Google Drive sign-in in a personal build, see [docs/google-setup.md](docs/google-setup.md). Never commit `src/google.json`, OAuth credentials, API keys, or personal data.

## Style and principles

- Plain ES modules (`"type": "module"`), plain JavaScript, HTML, and CSS — no transpiler or bundler step.
- Follow the code around your change and keep renderer windows sandboxed behind `src/preload.cjs`.
- Keep Dulo local-first with zero tracking, no Dulo backend server, and minimal dependencies.
- Register new settings and their bounds/migrations in `src/settings.js` and expose them in `src/groups.js`.
- Read [docs/design.md](docs/design.md) before changing recording, camera, zoom, or link architecture.
- Update [docs/design.md](docs/design.md), [README.md](README.md), [site/privacy.html](site/privacy.html), or [CHANGELOG.md](CHANGELOG.md) when behaviour changes.

## Pull request checklist

- [ ] Focused change explained in plain words
- [ ] `npm test` passes (or note which suites ran if you only have Windows or macOS)
- [ ] No personal data, `src/google.json`, OAuth tokens, bucket keys, or local paths
- [ ] No tracking, analytics, or unrequested external network calls
- [ ] Docs and `CHANGELOG.md` updated if behaviour changed

Your contribution is under the [MIT License](LICENSE).
