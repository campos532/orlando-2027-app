# Orlando 2027 — handover

Written 30 November 2026 at the end of the build, updated 2 December once it
was live. The trip is 5–20 June 2027.

**State:** live at **https://orlando-2027.netlify.app**, deployed from the
**public** repo `campos532/orlando-2027-app` on every push to `main`. 642
tests across 41 files, `tsc --noEmit` clean, `vite build` succeeds. The
wait-time collector runs on GitHub Actions every 15 minutes.

**Two repositories, on purpose.** `campos532/orlando-2027` is private and
holds the real development history — 82 commits, with the prices and your
work email in them. It is an archive and nothing deploys from it.
`campos532/orlando-2027-app` is public, starts from a single clean commit
authored by a GitHub noreply address, and is the one that matters: it is
public so that GitHub's scheduler actually serves the collector's cron, which
it never once did while the repo was private. The cost of that is that the
trip dates and hotels are readable by anyone, and the prices were stripped
before it was opened up.

```bash
npm install && npm run dev
```

**Note:** `node` is not on this machine's default PATH. Use
`export PATH="$HOME/.local/node24/bin:$PATH"` first, or run tools directly
as `./node_modules/.bin/vitest`, `./node_modules/.bin/tsc`,
`./node_modules/.bin/vite`.

---

## 1. What needs you

### 1.1 Keep an eye on the collector

The history behind "Hulk *usually* waits 40 minutes at 3pm" — the number every
swap suggestion is scored against — reaches your phone through three steps, and
it is worth knowing all three, because for the first two days only the first
one was running and the other two were missing entirely.

1. `collect-waits` (`collector/collect.mjs`, every 15 minutes) polls every park
   and appends raw readings to `data/waits/*.ndjson`. Its commits say
   `[skip ci]` on purpose: Netlify would otherwise rebuild 48 times a day and
   exhaust its 300 free build minutes within a week.
2. `aggregate-waits` (`collector/aggregate.mjs`, 05:19 UTC, when every Orlando
   park is shut) folds those readings into per-hour buckets and writes
   `src/data/wait-averages.json`. An hour bucket needs at least 3 readings
   before it is written at all; anything thinner stays `null` so the app falls
   back rather than trusting a number built on one sample.
3. That commit deliberately does *not* say `[skip ci]`, so Netlify rebuilds and
   the new averages reach the phones. The app imports the JSON at build time —
   it never fetches `data/waits/` — so without a rebuild, nothing changes no
   matter how much has been collected.

Collecting without aggregating fills the repository and changes nothing you can
see, which is the failure that actually happened. It started on 2 December 2026
and needs months.

The Trip screen shows how many readings the dataset holds and when it was
last built, so you can sanity-check it at a glance. If that line stops moving,
the collector has died — see 1.2, which is the usual reason.

Every week it is not running is history that cannot be recovered.

### 1.2 Put a monthly reminder in your calendar

GitHub disables scheduled workflows after **60 days of repository
inactivity**, and the collector's own commits do *not* reset that clock. Push
any trivial commit once a month. Without this it dies quietly in February and
you find out in June. The trip screen now shows how many readings the dataset
holds and when it was last built, so you can sanity-check it at a glance.

The other way a schedule goes quiet is contention. Both jobs run on odd
minutes (:03, :18, :33, :48, 05:19) rather than round ones, because those
are the minutes every cron on GitHub crowds into and a scheduled run that
arrives during a load spike is dropped rather than queued. If you ever edit
the cron, keep the awkward minutes.

### 1.3 Hosting — done, but know where it lives

Live on **Netlify** at https://orlando-2027.netlify.app, redeploying on every
push to `main`. `netlify.toml` carries the build command, publish directory,
Node version, an SPA fallback and the cache headers the service worker needs,
so there is nothing to configure by hand.

**Not GitHub Pages**, although it would now work: Pages needs a public repo
or a paid plan, and the deploying repo is public since 2 December 2026.
Netlify was set up first, is configured and working, and moving gains nothing.
`.github/workflows/pages.yml` is kept and set to manual-only. Do not run it
casually — two hosts serving the same app is how you end up debugging a phone
that is pinned to the wrong one.

`base: './'` means a sub-path is fine, so any static host over HTTPS works if
you want to move. HTTPS is the part that matters: without it the app cannot be
added to an iPhone home screen, and that is the whole delivery mechanism.

If a "Powered by Netlify" badge sits over the bottom tabs, that is Netlify's
own HUD, injected server-side. Turn it off in the Netlify project settings —
nothing in this repo puts it there, and the app deliberately does not pad
around it.

### 1.4 Check it on a real iPhone before June

Three things could not be verified here:

- **The service worker.** The config is correct and the build emits it, but
  this machine's embedded browser refused to register it with a generic error.
  Until it registers on a real phone, a genuinely cold offline launch is
  unproven. (Your *data* works offline regardless — that is the app's own
  cache, which is tested.)
- **A cold launch in airplane mode**, after installing to the home screen.
- **Standing still in a long queue.** If iOS stops delivering location updates
  while you are stationary, the fix expires after five minutes and walking
  times show "—". Safe and honest, but worth knowing it happens.

### 1.5 Pick your favourites, then share them

Nothing plans anything until you do. **Browse** → star rides, character meets
and shows. This is the screen that makes it yours.

Then, because the two phones do not sync: **Trip → Make a code**, send it to
her, she pastes it under **Import their picks**. She sees a summary before
anything is applied. Afterwards every row is marked **BOTH**, **YOURS** or
**THEIRS**, so you can each see what the other cares about. Re-share whenever
you change things; a new import replaces the old one.

To check a day actually works, **Trip → Preview** on any date. It renders that
day's plan from your favourites without touching the trip, and says plainly
that the queue times are today's, not that day's.

### 1.6 Confirm three trip facts

- **Do you have Disney park tickets?** The extras list has Memory Maker for
  two days, but no Disney admission is named anywhere. Memory Maker is the
  photo package; it does not get you through the gate. If the 18th and 19th
  are Animal Kingdom and EPCOT, that is two park tickets each, and Disney
  pricing rewards booking early. **This is the one that costs real money if it
  is missed.**
- **Which rides are actually single-use** when you collect the SeaWorld (12th)
  and Busch Gardens (14th) Quick Queue passes. The app currently assumes
  Penguin Trek, Pipeline: The Surf Coaster and Expedition Odyssey Fire & Ice at
  SeaWorld, and Iron Gwazi at Busch — all four verified against the live API,
  but operators change the carve-out list.
- **Epic Express.** Your Royal Pacific Express covers Universal Studios and
  Islands of Adventure only. Epic is excluded and sells its own, separately.
  The 7th (rope-drop on Early Entry) is fine; the 8th's "remainder of Epic" is
  the weak spot.

Also worth a check nearer the time: **Volcano Bay** (9 June) was closed for
refurbishment from late October 2026, reopening around 24 March 2027.

### 1.7 Guesses of mine you may want to change

- **18 June = Animal Kingdom, 19 June = EPCOT.** You said "Animal Kingdom and
  probably EPCOT"; the allocation across your free days was mine. The day
  editor swaps them.
- **Ride durations** (`src/data/durations.ts`) are informed guesses — the API
  does not publish them. 39 entries plus a 10-minute default.
- **Quick Queue is assumed to behave like Express** (~10 minutes) once used.
  The spec gives that figure for Express only.

---

## 2. Decisions I made on your behalf

Every one of these was a judgement call. They are listed so you can overturn
whatever I got wrong.

### Changed what the app does

1. **Browse groups by kind, not by land.** The wait-time API carries no land
   data at all — no field, every parent is the park, and the ride's external id
   encodes only operator/park/type. Joining a second API by ride name would
   break silently; clustering coordinates gives unnamed blobs. *Cost if wrong:*
   a flatter browse screen for parks with 15–25 attractions.
2. **No service-worker cache for the live API**, against my own plan. The app's
   own cache stamps every reading with its age and says "20 min ago, can't
   refresh". A service worker returning an indistinguishable 200 would have
   shown 14-day-old queues as live *and* fed invented readings into the data
   that decides when to spend your single Iron Gwazi skip. Shell precaching
   stays, so offline launch is unaffected. *Cost if wrong:* one fewer cache
   layer on a path already covered.
3. **A spent one-shot is priced at ~10 minutes, not full standby.** A completed
   ride leaves the plan, so a spent skip still in the plan is one you are about
   to board with. The spec said the opposite; I amended the spec. *Cost if
   wrong:* if you spend the skip and then abandon the queue, the rest of the
   day is planned too optimistically for that ride.
4. **One-shot prompts re-arm.** Saying "not now" to Iron Gwazi at 40 minutes
   does not silence it forever — it asks again once the queue is materially
   worse. Otherwise you end the day with an unused skip. *Cost if wrong:* one
   extra prompt on a genuinely worse queue.
5. **A one-shot only fires when it saves ≥25 minutes** (the swap threshold plus
   the pass's assumed wait), and only at the day's worst observed queue, after
   at least three readings. Without the floor it would have offered to burn
   your skip on a walk-on. *Cost if wrong:* one tunable constant.
6. **Swap sensitivity is one knob** (`net ≥ 15` minutes after walking costs). An
   implementer added a second hidden gate; I removed it, because tuning the
   documented knob would otherwise not work. *Cost if wrong:* slightly more
   suggestions.
7. **Drift is counted, not slotted** — "the plan said you'd have done 4 by now;
   you've done 3" — and labelled "vs this morning's plan". The slot-based
   version was wrong precisely *because* the app reorders your day. *Cost if
   wrong:* the figure shifts if you add a favourite mid-day.
8. **"Not now" on a swap does not delete the ride.** It declines that one
   suggestion and goes quiet until the opportunity is materially better. *Cost
   if wrong:* nothing; this was a straight bug.
9. **A spilled ride "moved" to another day is shown as dropped on the original
   day**, with transient "Moved to Tue 8 Jun" feedback rather than a persisted
   "moved" record — which would have needed invalidating on every later change.
   *Cost if wrong:* the feedback is lost on remount.
10. **Two-park days split proportionally.** If everything fits, you hop when the
    first park runs out; if not, each park gets a share of the day scaled to
    what you want to do there. The first version would have let Universal eat
    the whole of 8 June and silently never schedule Epic. *Cost if wrong:* a
    lopsided day splits by arithmetic rather than judgement; pin a transfer in
    the day editor to override.
11. **Early Park Admission only on days you actually have it** — Universal
    on-site hotels yes, the Sheraton Airport on your Disney days no.
12. **A second day at the same park remembers the first**, unless the day has
    unlimited Express (10th and 11th), where re-riding is the point.
13. **Past anchors are hidden on the card, shown on the timeline.** A finished
    lunch has no place on "what now"; the timeline is the day's history.
14. **Shows and meets pin the next performance only**, not all five, with a
    "Seen it" so it stops asking.

### Mechanical rulings (no behaviour change)

15. Built on `main` with no worktree — the repo was created for this plan alone.
16. The collector duplicates the park list and hour-bucketing rather than
    importing from `src/`, so it runs on bare Node with no build step.
17. Historical averages need ≥3 samples in an hour bucket before the app trusts
    them; thin buckets fall through to the live fallback.
18. Several function signatures were made stricter mid-build (a required `hour`,
    a required `at`, an explicit `{ stale, fetchedAt }` return) so that
    forgetting them is a compile error rather than a silently wrong answer.
19. One-shot names are matched by normalised prefix *and* stored at their exact
    current API spelling — two of the four did not match before this.
20. `src/domain/reflow.ts` and `isUnusuallyShort` were deleted as dead code once
    a better approach superseded them.

### Added after it went live (2 December)

21. **The two phones share picks by code, not by sync.** The code carries
    favourites, day re-assignments and dining bookings — the *trip decisions*.
    It deliberately does **not** carry what you have ticked off, skipped or
    spent: that is one person's progress through a day and would be wrong on
    the other phone. *Cost if wrong:* you re-share after changing things.
22. **An import never merges into your own list.** Imported picks live in a
    separate set, so the app can always tell whose is whose. Starring and
    un-starring only ever touch your own. *Cost if wrong:* nothing — this is
    what makes the BOTH / YOURS / THEIRS marks possible at all.
23. **"We both want this" affects what *fits*, not what comes *next*.** You
    corrected me here and you were right: queue time still decides the order,
    so the app will never walk you past a short queue to reach a joint pick.
    The preference only engages when the day is oversubscribed, and then it
    gives up exactly one solo pick and re-plans, keeping the trade only if it
    actually rescues a joint pick. A day where everything fits is unchanged.
24. **Forget-their-list restores what the import replaced**, and keeps anything
    you have edited since, saying which in the confirmation. *Cost if wrong:*
    an edited day survives a forget, which is the safer direction.
25. **Previewing a day is read-only.** It cannot tick, drop or book, because
    the store is keyed by date — a tick while previewing 8 June would write
    into 8 June's real record and the card would open in Florida with rides
    already struck off and no explanation.
26. **One sans-serif stack set once on `html, body`.** Half the app was
    rendering in Times because the shell set no font and only the screens did.
27. **The shell owns the viewport height, using `100dvh`.** Every screen used
    to demand `100vh` *inside* a container that was already `100vh`, so every
    page scrolled through dead space. `dvh` is what makes iOS Safari's toolbar
    behave.

---

## 3. Known gaps

Deliberate, with reasons.

- **A ride pushed off your day is not offered as a swap**, even if you walk past
  it empty. That is an *insertion* into a full day, not a swap — a different
  feature.
- **A starred show in the park you have not walked to yet is not pinned.** It is
  listed with its reason, but no time is reserved and no transfer is scheduled
  for it, so it can still be missed. The correct fix is a transfer model that
  treats a cross-park commitment as a deadline — a redesign, not a patch.
- **Booking a restaurant from the day editor's own form** does not clear its
  "add a booking time" prompt (only booking from the prompt itself does). Every
  such row has a Drop, so there is always a one-tap exit.
- **No sync between your two phones**, no accounts, no push notifications — all
  explicit non-goals. The app is glanceable, not interruptive. The share code
  seeds her app from yours; it does not keep you in step during a day. If you
  tick Hulk off, her timeline still thinks you have not ridden it, and the two
  drift figures diverge. One of you drives, or you live with two pictures.
- **A second import carrying different dates** leaves the first import's other
  day changes in place as yours, and forget cannot remove them. Rare, and the
  safer direction.
- **Preview shows the shape of a day, not a forecast.** It plans from that
  day's opening time using *today's* live queues, and says so. Two knock-on
  effects: today's show and character-meet times do not become pinned anchors
  on a previewed day (they read as already over against that morning), and if
  you preview one day while standing inside a different park, your location
  still counts, so the walking numbers will be odd.
- **~89 minor findings** were reviewed and deliberately deferred: test-hygiene
  notes, and hardening against inputs this app's own code cannot produce. None
  changes what you would see.

---

## 4. How it is put together

- `src/domain/` — pure logic, no React, no clock, no network. The planner, the
  swap rule, the pass model, expected waits, geometry, park-local time.
- `src/api/` — the only thing that talks to the outside world, with its own
  validated cache that reports the age of everything it serves.
- `src/state/` — your saved trip, persisted to the phone.
- `src/ui/build*.ts` — pure view models, separately tested. The screens are thin
  painters over them, which is why a bug in "what to show" is catchable.
- `collector/` — dependency-free Node, runs on a schedule, knows nothing about
  the app.

Design and plan: `docs/superpowers/specs/` and `docs/superpowers/plans/`.
The approved screen mockup: `docs/superpowers/mockups/day-screen.html`.
