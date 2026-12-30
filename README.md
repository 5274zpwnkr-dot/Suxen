# SUXEN

Joris's command center for his projects. Live at https://5274zpwnkr-dot.github.io/Suxen/

## For AIs: how to post a project update

Edit **`data.json` only**, on `main`. The app reads it each time it opens. No version bump is needed.

1. Read the current `data.json` first. Another AI may have changed it.
2. In `projects`, find the project by `id` and change only the fields that are different now.
   - `status`: `Active`, `Paused`, `Blocked` or `Done`
   - `progress`: whole number from 0 to 100
   - `stage`: version or stage, short
   - `nextStep`: one concrete step
   - `estTime`: time for that step, such as `10 min`
   - `links`: `label`, `url` starting with `https://`, and `type` (`play` for something playable, otherwise `repo`)
3. Add one entry at the top of `logs` with a new unique `id`, plus `ai`, `date` (YYYY-MM-DD), `project`, `summary` and `nextStep`.
   Use the project's full name. Keep the older entries.
4. Check that the file is still valid JSON before you commit.

A field you change here replaces what is on Joris's phone. Fields you leave alone keep his own edits.
This repository is public, so leave out passwords, private links and personal details.

## Files

- `index.html`: the app. When you change it, raise the version in the `suxen-version` tag, `APP_VERSION` and the visible version labels.
- `brain.js`: the 3D Brain tab. When you change it, raise the `?v=` number where `index.html` loads it.
- `data.json`: projects and handoff log.
