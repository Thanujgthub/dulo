## What and why

## How it was tested

- Operating system: Windows 11 / Windows 10 / macOS (version and Apple silicon or Intel)
- Checks run: `npm test` / `npm start` / `npm run build`

## Checklist

- [ ] Relevant tests pass (`npm test` locally, or explain which suites were skipped)
- [ ] No personal data, `src/google.json`, OAuth tokens, bucket keys, or local paths
- [ ] No tracking, analytics, or unrequested external network calls
- [ ] Settings changes are registered in `src/settings.js` and `src/groups.js` (with migrations in `modern()` if needed)
- [ ] Docs (`README.md`, `docs/design.md`, `site/privacy.html`) and `CHANGELOG.md` updated if behaviour changed
