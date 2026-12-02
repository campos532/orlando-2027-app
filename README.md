# Orlando, 5–20 June 2027

An offline-first installable web app for one holiday: two people, Orlando and Tampa. It answers one
question at a time — *what now?* — and one more on the next screen — *are we OK?*

It is deliberately small and deliberately hard-coded. There are no accounts, no server and no
settings: the trip, the hotels, the passes and the parks are data in `src/data/`, and everything the
two travellers do is kept on their own phones.

## Running it

```sh
npm install
npm run dev      # local dev server
npm test         # the whole suite
npm run build    # tsc --noEmit, then a static build into dist/
```

## Getting it onto two phones

The build in `dist/` is static files with a relative `base`, so it works at a domain root or under a
sub-path. It must be served over **HTTPS**: without an HTTPS origin a browser will not offer to add it
to a home screen, and the home screen is how this app is meant to be opened.

`.github/workflows/pages.yml` publishes `dist/` to GitHub Pages on every push to `main`. Set
**Settings → Pages → Source** to *GitHub Actions* once, and the URL appears on the workflow run.

That is one option, not the only one. Netlify, Cloudflare Pages, Vercel or any static host will do;
point them at `npm run build` and `dist/`. If you move it, nothing in the code needs changing.

On each phone: open the URL in Safari (iOS) or Chrome (Android), then *Share → Add to Home Screen*.
Open it once on wifi before the trip so the service worker has the shell and the ride lists cached.

## The wait-time collector

`collector/` is a dependency-free Node script that records standby waits every fifteen minutes, so
that by June the app knows what each ride *usually* waits at each hour rather than shrugging and
assuming thirty minutes.

```sh
npm run collect     # one pass, appends NDJSON under data/waits/
npm run aggregate   # rolls it up into src/data/wait-averages.json
```

`.github/workflows/collect.yml` runs the collection on a schedule and commits the raw data.

### ⚠️ Check in on this repository once a month, December 2026 to June 2027

**GitHub disables scheduled workflows after 60 days of repository inactivity, and pushes made by the
workflow's own token do not reset that clock.** The collector is meant to run for six months with no
human commits in between, which is exactly the situation that silently switches it off.

So, once a month until the trip: open the repository, check the **Actions** tab shows recent
`collect-waits` runs, and push *something* — a commit from your own account, even a whitespace change,
is enough to reset the 60-day timer. If GitHub has already disabled the workflow it will say so at the
top of the Actions tab, with a button to re-enable it.

This is a human job on purpose. No amount of code inside the repository can keep its own scheduler
alive, and pretending otherwise would be the "dying without signal" failure the app is written to
avoid.

The app itself will not hide the damage either: the trip screen shows one line saying how many
readings the history holds, how much of the day they actually cover, and when they were last
collected. If that date stops advancing, the collector has stopped.

## How it is put together

- `src/domain/` is **pure**. No React, no `Date.now()`, no `fetch`, no globals. Every input is an
  argument, so every rule can be tested as arithmetic.
- `src/ui/build*.ts` are pure view-model functions. The screens are thin painters over them.
- `buildTimeline` reuses `buildFace`, so the "what now?" card and the "are we OK?" timeline cannot
  disagree about the same day.
- `src/data/` is hand-written trip data: parks, hotels, passes, transit times and ride lengths. The
  ride-length table in `durations.ts` is a tunable assumption, and is meant to be edited.
