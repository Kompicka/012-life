# 012_Life — Party Photobook

## Rule #1 — Memory discipline
**Anything important learned or decided during this project MUST be written into this file immediately** — decisions, constraints, people names, gotchas, credentials locations (never secrets themselves), TODOs. This file is the project's brain. Update it in the same turn the decision is made.

## What this is
A professionally-done, historical photo memory book ("kronika") of parties for a group of old friends. Hosted on GitHub (GitHub Pages). The source of truth is **this directory**: one folder per party, JPGs inside. Friends will receive the link, and should be able to contribute their own parties/photos. A person filter ("Kompíček") uses **face recognition** to show only photos that person appears in.

## Directory facts (verified 2026-08-14)
- 7 party folders, ~330 JPGs, ~65 MB total — fits GitHub fine.
- Flat structure: `<party folder>/<photo>.jpg`, no subfolders.
- Folder naming is inconsistent: `2005_4_30 - Name`, `2006 - 7.2 Name`, `2009_24_7 - Name` (day/month order varies). Parser must handle all variants; a `party.json` per folder can override title/date.
- Junk files present: `desktop.ini`, `*.url` — must be ignored by the build.
- Folder/photo names are Czech.

## Architecture (planned)
- **Static site on GitHub Pages** — no server, no database. The repo IS the database.
- **Build pipeline (GitHub Actions, on every push):**
  1. Scan party folders → parse dates/titles (+ optional `party.json` overrides).
  2. Generate web-sized images + thumbnails (originals stay in repo but the site serves optimized versions) + read EXIF dates.
  3. **Face recognition** runs in the Action (Python on Linux): detect faces, compute embeddings, match against labeled reference photos in `people/<Name>/*.jpg`. Output `data/manifest.json` (parties, photos, people→photos map).
  4. Deploy site + generated assets as a Pages artifact (generated files do NOT pollute the repo).
- **Frontend:** static, fast, photo-first. Timeline of parties → gallery → fullscreen lightbox. People bar with face-chip avatars; clicking a person filters every view to their photos.
- **Three.js background:** subtle, sleek animated background (user request 2026-08-14). **Photos are always the priority** — background must be low-contrast, dark, cheap on GPU, paused when lightbox is open, and degrade gracefully (plain gradient) on weak devices.
- **Contributions from friends:** decision pending (see Open decisions).

## People / faces
- Recognition is matched against reference faces in `people/<Name>/` (a few clear photos per person). Owner labels people; pipeline does the rest. Unmatched faces are clustered and listed on a hidden `/admin` review page so new people can be labeled easily.

## Decisions (2026-08-14, confirmed by owner)
- **Uploads:** In-site upload page backed by a free **Cloudflare Worker** that holds a GitHub token and commits photos to the repo. Friends need no GitHub account — just the site + a shared upload password. Worker code lives in `worker/`; owner deploys it once (see `worker/SETUP.md`). Until deployed, the upload page shows a graceful "send photos to owner" fallback.
- **Privacy:** Link-only — site is live on GitHub Pages but `noindex`, not linked publicly.
- **Language:** Czech UI.
- **Face labeling:** Auto-cluster all faces at build; owner names clusters on a private review page (`admin.html`), which commits `people/labels.json` through the Worker (admin password). Build propagates names to new photos via embedding nearest-neighbor.
- **Face engine:** `face_recognition` (dlib) in GitHub Actions — models bundled in the package (no flaky runtime downloads), `dlib.chinese_whispers_clustering` for clustering. Runs only in CI; local builds skip faces gracefully.
- **Party folders moved to `parties/`** to separate data from site code. Canonical new-folder format: `parties/YYYY_MM_DD - Name`.
- Ambiguous folder dates (e.g. `2009_01_05`): parser tries day/month heuristics, then median photo EXIF date to disambiguate; `party.json` in the folder overrides everything.
- Generated output (`_build/`) is never committed — the GitHub Action builds and deploys it as a Pages artifact.

## Build/verify log (2026-08-14)
- Local build verified: **9 parties, 437 photos**, all manifest assets present, all JS parses as ES modules. Preview: `py -3.12 -m http.server 8012 --directory _build`.
- `2011_12_31 - Silvestr…` keeps photos in a **subfolder** → scanner uses `rglob` (recursive).
- **EXIF disambiguation proved itself:** folder `2006 - 7.2 Becka u EG` reads as 7 Feb in Czech, but photo EXIF is unanimous 2006-07-01 → build picked July. Trust EXIF.
- **Videos (~420 MB of .3gp in the 2011 folder) are gitignored** — too heavy for the repo. Kept locally only. TODO: future video support (likely via a separate storage, not git).
- `statistics.median` can't average two `date`s → use `median_low`.
- Owner's GitHub account: **Kompicka** (gh CLI authenticated). Repo: `Kompicka/012-life`, public (free GitHub Pages requires public repo).

## Published (2026-08-14)
- Repo: https://github.com/Kompicka/012-life · Site: https://kompicka.github.io/012-life/
- Pages enabled with `build_type=workflow`; every push to main rebuilds + redeploys.
- First CI build takes ~15–25 min (dlib source build + face detection on 437 photos); later builds are fast (pip cache + `_cache` face cache keyed by photo content).

## First deploy verified (2026-08-14, overnight)
- Run 1 succeeded in **12 minutes** (dlib build + HOG detection over 437 photos); run 2 (cache hit) took **93 seconds** — that's the rebuild time friends' uploads will see. (An earlier "2h" estimate was a PowerShell timezone-parsing artifact — when computing elapsed time from GitHub's UTC timestamps, use `gh run view --json createdAt,updatedAt` deltas, not local `Get-Date` arithmetic.)
- Live site verified via deployed data: 9 parties / 437 photos in manifest, **501 faces in 132 clusters** in faces.json, sample images + admin.html all HTTP 200.
- Named people = 0 until the owner labels clusters on admin.html (expected).
- Do NOT change face detection params (model/upsample) casually — the cache key is only file-hash + CACHE_VERSION, so changed params require a CACHE_VERSION bump, which reprocesses everything (~2h) and orphans existing labels.
- A persistent session monitor watches CI results; local preview server on :8012.

## Photos removed from GitHub (2026-08-14, owner request)
- Owner asked to delete all photos/videos **from GitHub** "for now", keeping the app live.
- Done via: `parties/*` gitignored (with `.gitkeep` so builds work), history squashed to a single orphan commit (public repo — old commits would otherwise still expose the photos), force-pushed.
- **Local photos in `parties/` are untouched** — they are the only copy (videos were never pushed).
- The live site now shows the empty state; the app, upload flow, and pipeline all stay functional.
- CI face-cache entries (embeddings, not photos) were kept → restoring photos rebuilds fast.
- **To restore photos:** remove the `parties/*` + `!parties/.gitkeep` lines from .gitignore, `git add parties && git commit && git push`.
- Old Pages artifacts (2×240 MB built site incl. photos) deleted from Actions. History squashed via orphan commit + force push; note GitHub may retain unreachable objects server-side for a while (fetchable only by exact SHA).
- Owner dropped 5 NEW party folders at repo root on 2026-08-14 (Sraz-27.12.06, Siner kolaudacka, Clovece napi se-07, Moravan, Morcata a Nsoci — 178 photos). Moved into `parties/` locally, never pushed. Several lack dates in names → date parser will rely on EXIF median when they go live.

## TODO / next steps for the owner
1. Deploy the Cloudflare Worker (`worker/SETUP.md`), put its URL into `site/js/config.js` → uploads + admin saving go live.
2. Open `https://kompicka.github.io/012-life/admin.html` after the first face build and name the clusters (Kompíček etc.).
3. Send friends the link + upload password.
4. Future: video support (2011 folder has ~420 MB of .3gp, gitignored — needs non-git storage).

## Conventions
- New parties: create folder `YYYY_MM_DD - Party name` (canonical format going forward), drop JPGs in.
- Never commit secrets. Ignore `desktop.ini`, `Thumbs.db`, `*.url`, `*.ini`.
