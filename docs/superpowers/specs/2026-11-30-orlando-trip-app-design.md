# Orlando 2027 — trip planner design

**Date:** 2026-11-30
**For:** two travellers
**Trip:** 5–20 June 2027, Orlando and Tampa
**Status:** awaiting approval

---

## Intent

A private trip app for two people on one specific holiday. It holds what they
have booked, turns each park day into a plan, and then keeps that plan honest
while they are in the park — re-flowing it as they tick things off, fall
behind, change their minds, or walk past a ride that happens to be empty.

The reason it has to exist: across fifteen days they hit **four operators**
(Universal, SeaWorld/Busch, Disney, Discovery Cove) with **five different
queue-skip arrangements**, each with its own rules about which park and which
rides it covers — and two of them have per-ride exceptions buried inside an
otherwise unlimited pass. No existing app knows all of that at once, and
certainly not alongside their own favourites. Holding it in your head at 11am
in 33°C is exactly where a trip goes wrong.

The sharpest single use case, in the user's words: *"Hulk is currently 2 min
wait, go do that now rather than wait 40 min for Spider-Man"* — with the
qualifier that it is only worth it if they are near it.

## Goals

1. Hold the trip: days, hotels, park assignments, tickets and extras, including
   days that are still undecided.
2. Maintain **one shared favourites list** for the two of them — rides, shows,
   character meets and restaurants — settled before the trip.
3. Build a plan for each park day around fixed-time anchors.
4. Keep it live in the park: show where they are against the plan, and re-flow
   when reality diverges.
5. Propose opportunistic swaps, scored on time saved **minus walking cost**.
6. Allocate scarce one-shot queue skips to the moments where they save most.
7. Be instantly readable at arm's length, in sunlight, while walking.
8. Keep working when the signal does not.

## Non-goals

- No sync between the two phones. They expect to be together; each phone keeps
  its own copy of the shared list. (Revisit only if that assumption breaks.)
- No accounts, login, or server-side storage for the app itself.
- No booking, purchasing, or ticket scanning.
- No Disney Lightning Lane or Genie+ integration — not purchased.
- Magic Kingdom and Hollywood Studios are out of scope. Same API shape, so
  trivially addable if plans change.
- Not a product for anyone else's trip. Hard-coding this trip is allowed and
  preferred where it saves effort.
- No background push notifications in v1 (see Constraints).

## Anti-goals

Things that would make this a failure even if it technically worked:

- **Silently rearranging the plan.** Every change is proposed and acknowledged.
  A plan that shuffles itself behind your back is worse than no plan.
- **Nagging.** A nudge that fires every ten minutes gets ignored by day two.
  Better to stay quiet and be right than noisy and occasionally useful.
- **Dying without signal.** The plan must open and function offline; only live
  waits should degrade.
- **Needing maintenance mid-trip.** If keeping it accurate costs them attention
  during the day, they will stop using it. This is why anchors are editable
  in-app rather than seeded and redeployed.

## Constraints

- Both users are on iPhone. Target is Safari, installed to the home screen.
- Park wifi and cellular are unreliable → offline-first, local storage.
- `api.themeparks.wiki` publishes rate-limit headers → poll at most every
  2 minutes per park, cache aggressively, back off on 429.
- Park hours publish roughly 30 days ahead. June 2027 hours will not exist
  until around May 2027; the app must work with them missing.
- **The Royal Pacific Express Pass does not cover Epic Universe** — verified.
  It covers Universal Studios Florida and Islands of Adventure only, and is
  valid on both check-in and check-out day (10th and 11th).
- Volcano Bay is closed for refurbishment from 26 October 2026, reopening
  around 24 March 2027. Confirm before the trip; expected open by June.
- If Queue-Times data is used, "Powered by Queue-Times.com" must be displayed
  with a link.

## Approaches considered

**A — Installable web app, local-first. ← chosen**
Static site, installed to the home screen, all trip state on-device, live data
fetched directly from the browser. Free to host, instant updates, no install
friction, identical on both phones, fully functional offline.

**B — Native iOS app via TestFlight.**
Buys exactly one thing that matters: notifications that buzz an unopened
pocket. Costs an Apple developer account, slow build-install cycles, and
90-day TestFlight expiries that would land mid-trip. Rejected — the user
confirmed glanceable is enough.

**C — Server-backed web app with accounts.**
Only earns its keep if the two phones need to stay in sync, which the user
ruled out, and it introduces a failure mode exactly where connectivity is
worst. Rejected.

**Chosen: A.** The user described outcomes rather than technology and handed
the how over; this is my call, not something they agreed to. The honest cost
is that the nudge is *pull*, not *push* — correct the moment they look, rather
than interrupting. They accepted this explicitly.

An earlier draft assumed a relay function was needed to get around CORS. That
was wrong: `api.themeparks.wiki` returns `access-control-allow-origin: *`, so
the browser calls it directly and the app is genuinely static.

## Data sources (verified 2026-11-30)

**Primary — `api.themeparks.wiki` v1.** No key, CORS open. For every park on
this trip:

- `/entity/{id}/children` — attractions, shows and restaurants, **every one
  with latitude and longitude**. This is what makes walking-distance scoring
  real.
- `/entity/{id}/live` — standby waits, and `showtimes` for shows and character
  meets during operating hours.
- `/entity/{id}/schedule` — opening and closing times, with `EXTRA_HOURS`
  distinguished from `OPERATING`, which is how Early Park Admission surfaces.

**Character meets come from this feed as `SHOW` entities** — *Meet Mario and
Luigi*, *Meet Princess Peach*, *Meet Toothless and Friends*, *Meet Donkey Kong*
(Epic); *Meet Spider-Man and the Marvel Super Heroes*, *Raptor Encounter*
(IOA); *Meet Moana*, *Meet Favorite Disney Pals* (Animal Kingdom). They carry
coordinates and live times, so they need no hand-curation.

Park IDs in scope:

| Park | themeparks.wiki | queue-times |
|---|---|---|
| Universal Studios Florida | `eb3f4560-2383-4a36-9152-6b3e5ed6bc57` | 65 |
| Islands of Adventure | `267615cc-8943-4c2a-ae2c-5da728ca591f` | 64 |
| Epic Universe | `12dbb85b-265f-44e6-bccf-f1faa17211fc` | 334 |
| Volcano Bay | `fe78a026-b91b-470c-b906-9d2266b692da` | 67 |
| SeaWorld Orlando | `27d64dee-d85e-48dc-ad6d-8077445cd946` | 21 |
| Aquatica Orlando | `9e2867f8-68eb-454f-b367-0ed0fd72d72a` | 94 |
| Discovery Cove | `91f5c7f3-373b-42e1-9f24-f769e4a3f7da` | — |
| Busch Gardens Tampa | `fc40c99a-be0a-42f4-a483-1e939db275c2` | 24 |
| Animal Kingdom | `1c84a229-8862-4648-9c71-378ddd2c7693` | 8 |
| EPCOT | `47f90d2c-e191-4239-a466-5892ef59a88b` | 5 |

**Historical waits must be collected; they are not published.** Verified: the
Queue-Times per-ride JSON endpoint returns 403, and the HTML ride pages carry
no averages table. There is no free, machine-readable source of "what does
this ride usually wait at 3pm".

Since `expectedWait(ride, hour)` appears in the swap rule *and* in every flow
item's estimate, this must be gathered. **A separate scheduled collector polls
all nine parks every 15 minutes from now until the trip**, appending to a
dataset the app bundles at build time. Started in December 2026, that is
roughly six months of real per-ride, per-hour history by June. It is small,
independent of the app, and time-sensitive — every week not running is history
that cannot be recovered.

Fallback while the dataset is thin: score a ride's current wait against the
distribution of waits observed across that park *today*, which needs no
history at all and degrades gracefully.

## The trip

**Hotels**

| Nights | Hotel |
|---|---|
| 5–6 Jun | Orlando, International Drive |
| 6–10 Jun | Cabana Bay (Universal value — Early Park Admission, no Express) |
| 10–11 Jun | Royal Pacific (**Unlimited Express, USF + IOA only**) |
| 11–13 Jun | Hilton Grand Vacations SeaWorld (car collected 11th) |
| 13–16 Jun | Oasis Bay Suites, Tampa |
| 16–20 Jun | Sheraton Suites Orlando Airport |

**Days**

| Date | Plan | Queue-skip |
|---|---|---|
| 5 Jun | Travel, arrive | — |
| 6 Jun | Discovery Cove, dolphin swim, 7am | n/a |
| 7 Jun | Epic Universe | none — rope drop on Early Entry |
| 8 Jun | Universal Studios + remainder of Epic | none |
| 9 Jun | Volcano Bay, rest | none |
| 10 Jun | USF + Islands of Adventure | **Express, unlimited** |
| 11 Jun | USF + Islands of Adventure | **Express, unlimited** |
| 12 Jun | SeaWorld | **Quick Queue Unlimited PLUS** + reserved seats |
| 13 Jun | Aquatica, then drive to Tampa | — |
| 14 Jun | Busch Gardens Tampa | **Quick Queue Unlimited** + Serengeti Safari |
| 15 Jun | Beach, wander | — |
| 16 Jun | Orlando — walking around, no park | — |
| 17 Jun | Orlando — walking around, no park | — |
| 18 Jun | Disney Animal Kingdom | none |
| 19 Jun | EPCOT | none |
| 20 Jun | Flight home, 00:55 | — |

The 18th and 19th are my allocation of the user's "Animal Kingdom and probably
EPCOT" across the days they had free; either can be swapped or dropped in the
day editor without touching code.

**Extras**

(Prices were stripped when this repository was made public. Nothing in the
app reads them: an extra applies to a day through the dates and parks it
covers, never its cost.)

- Discovery Cove **Ultimate** package — includes 14 consecutive days' admission
  and parking at SeaWorld, Aquatica and Busch Gardens from 6 June, covering the
  12th, 13th and 14th.
- SeaWorld Quick Queue Unlimited PLUS + reserved seating, 12th — for two.
- Busch Gardens Quick Queue Unlimited + Serengeti Safari, 14th.
- Universal Photo Pass · Disney Memory Maker, 2 days (**must be bought 3+
  days ahead** — matches the two Disney days) · SeaWorld PhotoKey and Busch
  PhotoKey, both optional.

## Queue-skip model

Five arrangements, three behaviours. This is the part no off-the-shelf app
gets right, and it is modelled per day, per ride.

| Day | Pass | Behaviour |
|---|---|---|
| 10, 11 | Express (USF + IOA) | **Unlimited.** Effective wait ≈ 10 min on covered rides. Epic excluded. |
| 12 | Quick Queue Unlimited PLUS | **Unlimited, with one-shot exceptions** — the newest coasters (Penguin Trek, Pipeline, Expedition Odyssey) are single-use. Confirm the exact list at the gate. |
| 14 | Quick Queue Unlimited | **Unlimited, with one-shot exception** — Iron Gwazi is single-use. |

**Unlimited coverage** removes a ride from scarcity. The planner front-loads
what the pass does *not* cover plus the fixed-time items, fills covered rides
into the gaps, and suppresses swap proposals for them — there is nothing to
save.

**One-shot coverage is the opposite: a resource to spend well.** Iron Gwazi on
the 14th is one skip, and using it at 10am when standby is 20 minutes wastes
it. The app tracks each one-shot as unspent/spent and, when standby climbs past
the day's observed peak for that ride, prompts: *"Iron Gwazi is at 75 min, the
worst it's been today. Use your skip?"*

The spent/unspent distinction lives in the **prompt**, not in pricing. A
one-shot ride is always costed at the pass's assumed wait, spent or not.
(This sentence used to say the opposite — that a spent skip dropped out of the
plan's assumptions and the timeline re-flowed at full standby. The code was
changed to this deliberately in `ffebc6f` and `2063d39`, and the spec is being
corrected to follow it rather than left in conflict.) The reason is that a
completed ride is never planned, so a spent one-shot still sitting in the plan
is one the skip was *just* spent on and not yet boarded: it will take the
assumed wait, not standby. Pricing it at full standby would make the rest of
the day read as half an hour behind for a queue they are about to walk past.

**Known limitation:** spend the skip, then abandon the queue without riding,
and the real cost is full standby while the plan still assumes ten minutes.
Nothing in the store tells "spent and abandoned" from "spent and about to
board", so nothing can tell the two apart; the timeline's drift figure is what
surfaces it, a few minutes later, as the day running behind.

## The planning model

A park day is a **timeline**, not a list.

- **Anchors** are pinned to the clock and do not move: shows, character meet
  windows, dining, park open and close, Early Park Admission, park-to-park
  transfers. Anchors are editable in the app at any time, so dining booked in
  spring 2027 needs no redeploy.
- **Flow items** sit between anchors. Each carries an expected wait for that
  hour, a walk time from wherever the previous item leaves you, and the
  attraction's own duration.
- A **cursor** tracks actual position in the day. Drift is `now` minus the
  planned time at the cursor, shown plainly ("35 min behind").

Three forces redraw the plan:

1. **Completion or skip** — cursor advances, everything downstream re-flows.
2. **Drift** — when items no longer fit before close, the app names what falls
   off the end and offers to drop it or move it to another day at that park. It
   does not quietly discard anything.
3. **Opportunity** — a favourited item scheduled later is unusually short now
   and near enough to be worth the detour.

### The swap rule

```
gain   = expectedWait(ride, scheduledHour) − currentWait(ride)
detour = walk(here → ride) + walk(ride → nextPlanned) − walk(here → nextPlanned)
net    = gain − detour
```

Propose when `net ≥ threshold` (start at 15 minutes, tune in use), the ride is
on the shared favourites list, it is currently open, **and it is in the park
they are standing in**. Show the arithmetic on the card — wait now, usual wait,
walk time, time saved — so a wrong call can be overruled rather than obeyed.

This makes the Hulk example work in both directions: 2 minutes while standing
beside it is an obvious yes; 2 minutes from across the park is a 12-minute walk
each way to save 30, and the app should say so rather than shout.

**Walking time** is haversine distance between coordinates × a path factor of
~1.35 (paths are not straight) ÷ a crowd-adjusted speed of ~1.0 m/s. Good
enough to rank; not a route.

**Never across parks.** The formula is nonsense between Epic and USF, which is
a shuttle bus, not a stroll. Two-park days (8th, 10th, 11th) are a single
timeline split by a transfer anchor with a hard-coded transit time, and swap
proposals never cross it.

## Screens

**Home — "next card"** (chosen from three mocked directions; see
`.superpowers/brainstorm/10286-1795998225/content/day-screen.html`). One
decision, large: what to do now, the wait, the walk, the usual wait, why it was
pulled forward, and two buttons — *in the queue* / *skip*. Beneath it, a compact
list of what follows, with anything that no longer fits greyed out.

**Swipe left — timeline.** The whole day: finished items struck through, a red
now-line carrying the drift figure, anchors marked, spill-over warning at the
bottom.

Other screens: trip overview (days, hotels, extras); per-park browse-and-
favourite; a day editor for assigning parks, editing anchors and resolving
undecided days.

A map view was mocked and deferred — it needs park map assets and answers
"what is around me" rather than "what now".

**Out of the planner:** Discovery Cove (6th) is reservation-based with no
queues, so it gets an itinerary card only. Volcano Bay (9th) **does** get the
full planner — Universal retired TapuTapu and all virtual lines on 1 October
2025, so it runs ordinary standby queues now.

## Left to the builder

- Framework, build tooling and hosting, within "static, installable, offline-
  first". Keep the dependency count low; this must still build in 18 months.
- Storage shape on device, and how the seeded trip is versioned against edits.
- Where the collector runs and how its dataset is bundled.
- Polling cadence, caching and back-off within the documented rate limits.
- Geolocation permission flow, and behaviour when denied or inaccurate indoors.
- Visual design beyond the agreed layout.
