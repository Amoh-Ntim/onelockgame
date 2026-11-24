# One Lock: The Captain's Chest

A daily, community-solved code-breaking game for Reddit, built on Devvit Web for the **Reddit Game of the Day Hackathon**.

- **Deadline:** Dec 8, 2026, 6:00 PM PST (**Dec 9, 2:00 AM Accra**). Target: submit by **Dec 7**.
- **Category:** Best Daily Game ($15,000). Also eligible for Honorable Mentions and the Feedback award (fill in the dev survey).
- **What to submit:** app listing on developers.reddit.com, plus a subreddit with a public demo post running the game.

---

## 1. The pitch

Every day a pirate captain locks his treasure chest with a secret code. Every player on the subreddit gets **3 guesses**. Every guess and its feedback goes on a **shared public board**, so the community cracks the chest together.

The captain is a **live animated character**. He watches every guess, his own and everyone else's, and reacts with smooth facial expressions and hand gestures. He starts out smug, gets nervous as the community closes in, panics near the end, and then either gives up in dramatic defeat or gloats if the lock holds.

---

## 2. Core rules

1. Once a day, a new chest appears in a new post. The code is **N slots** filled from a set of **pirate symbols** (repeats allowed).
2. A player picks symbols and submits a guess.
3. The lock answers with two numbers only:
   - **Exact:** right symbol in the right slot.
   - **Close:** right symbol in the wrong slot.
   It does **not** say which slots. That's what makes it a deduction puzzle rather than Wordle.
4. The guess goes on the shared board with the player's name, snoovatar and feedback.
5. After each guess, the **Possibilities Left** counter updates (e.g. 1,296 → 41).
6. A guess with every slot exact cracks the chest.
7. 3 guesses per player per day. Repeating a guess someone already made is blocked.
8. If nobody cracks it before reset, the captain wins and the code is revealed.

### Symbols (8 total; easier days use the first 6)
☠ Skull · ⚓ Anchor · 🧭 Compass · ⚔ Cutlass · 🦜 Parrot · 💎 Gem · 🪙 Doubloon · 🗺 Map
(Placeholder emoji. The final versions are custom-drawn icons, each with its own idle animation.)

### Difficulty by day of the week

| Day | Slots | Symbols | Possible codes | Tumblers |
|---|---|---|---|---|
| Mon | 4 | 6 | 1,296 | 1 |
| Tue | 4 | 7 | 2,401 | 1 |
| Wed | 5 | 6 | 7,776 | 1 |
| Thu | 5 | 7 | 16,807 | 1 |
| Fri | 5 | 8 | 32,768 | 2 |
| Sat | 6 | 7 | 117,649 | 2 |
| Sun | 6 | 8 | 262,144 | 3 |

**Tumblers:** on hard days the chest has 2–3 locks in a row. Cracking one reveals the next, each with a fresh code. This keeps busy subreddits from finishing in 10 minutes and gives people who arrive later something to do.

---

## 3. Credit and scoring

| Credit | How it's earned | Reward |
|---|---|---|
| **Cracker** | Made the guess that opened the final tumbler | "Cracker" flair for the day + the captain's defeat animation names them |
| **Key Clue** | Guess that ruled out the largest share of remaining codes (`1 − after/before`; ties go to the earlier guess) | "Key Clue" flair + gold highlight on the board |
| **Streak** | Made at least one guess on consecutive days (taking part counts, not winning) | 🔐 x7 / x30 streak badge in flair |
| **Wasted guess** | The guess was already impossible given earlier feedback | No penalty. The captain laughs, and a gentle tip shows which guess ruled it out |

**Community score:** the number of guesses it took to crack the chest, plus the time from opening to crack. Shown on the results screen and in the auto-comment.

---

## 4. The captain (character and animation system)

### Who he is
- **Placeholder name:** Captain Kojo "Ironlock".
- A charismatic Black pirate captain: tricorn hat, long coat, gold rings, a few gold teeth, a dry wit. Expressive, warm and theatrical, never a caricature.
- **Sidekick:** a parrot on his shoulder that squawks the feedback ("TWO EXACT! SQUAWK!") and gives side-eye comedy.
- **Optional Gold Coast touch:** the chest is full of Akan-style gold weights and doubloons, and the coat lining has a kente-inspired pattern. It gives the game its own identity without changing the pirate theme.

### How the animation is driven
The captain is controlled by **two continuous values** and a set of **one-shot reactions**.

**Continuous (blended every frame, never snapping):**
- `tension` (0 → 1) = `1 − log(remaining) / log(total)`. This controls his resting mood:

| tension | Resting mood | Face | Body / hands |
|---|---|---|---|
| 0.0–0.2 | Smug | Half-lidded eyes, smirk, slow blinks | Leaning back, arms folded, pats the chest |
| 0.2–0.5 | Alert | Eyebrows up, eyes follow the board | Strokes beard, drums fingers on the chest |
| 0.5–0.75 | Nervous | Brows knit, quick glances, tight lips | Tugs collar, shifts weight |
| 0.75–0.9 | Sweating | Sweat bead, forced grin, darting eyes | Wipes brow with hat, hugs the chest |
| 0.9–1.0 | Panicking | Wide eyes, mouth agape | Bites nails, sits on the chest |

- `focus`: where his eyes and head point (the symbol picker while you choose, the newest row when a guess arrives, the counter when it changes).

**One-shot reactions (play on top of the resting mood, then blend back):**

| Event | Reaction |
|---|---|
| Wasted guess (already impossible) | Belly laugh, slaps knee, parrot cackles |
| Weak guess (rules out < 30%) | Smirk, finger wag ("Arr, not even close") |
| Decent guess (30–70%) | Raised eyebrow, slow nod, "Hmm…" |
| Strong guess (> 70%) | Eyes widen, gulps, glances at the chest |
| New Key Clue (best so far today) | Spit-take with his drink, parrot falls off his shoulder |
| A tumbler cracks (not the last one) | Sharp gasp, slams the lid, points at the next lock |
| **Chest cracked** | Dramatic despair (hat over face) → grudging respect (tips hat to the Cracker) → throws a handful of coins at the screen |
| **Lock held at reset** | Victory jig, laughs, counts his coins |
| You've used all 3 guesses | Waves, "Come back tomorrow, matey" |
| Streak milestone | Salutes, the parrot drops a medal |
| Idle (no input for a while) | Blinks, breathes, yawns, polishes a ring, the parrot preens |

### Animation principles
- **Layers that blend:** face (brows, eyes, mouth), head, hands/arms and parrot are separate layers, so a finger wag can play during a nervous face.
- **Smooth everything:** tweened changes, easing on every movement, a bit of overshoot on reactions.
- **Always alive:** breathing, blinking and eye-tracking run all the time, even when nothing is happening.
- **Reacts to everyone:** realtime guesses from other players trigger reactions too, so watching the board feels like watching a show.

### Tools
- **First choice: [Rive](https://rive.app).** Its state machines take number inputs (`tension`) and triggers (reactions), and blend between states natively. That's exactly this system. One `.riv` file, small runtime.
- **Fallback:** a layered SVG rig animated with **GSAP** or **Framer Motion** if Rive won't run inside the Devvit webview (it uses WebAssembly; Devvit Web is "HTML/CSS/JS only", so **test this on Day 1**).
- **Art style choice:** smooth vector (best for blended expressions) vs. pixel art (matches your Ananse style, but every expression is drawn frame by frame, which takes far longer). **Recommendation: vector for the captain.** Pixel accents are fine elsewhere.

### The rest of the UI animation
- **Lock tumblers:** pins click into place, one per Exact, when feedback arrives.
- **Symbols:** bounce into slots when picked, with a satisfying snap on submit.
- **Feedback pegs:** pop in one at a time with a short delay for suspense.
- **Possibilities counter:** rolls down like an odometer; turns red and shakes under 10.
- **Board rows:** slide in live when other players guess; the Key Clue row glows gold.
- **Chest open:** lid bursts, coin particles, camera shake, flag unfurls with the Cracker's name.
- **Background:** gentle waves, lantern flicker, gulls. The sky gets darker and stormier as `tension` rises.
- **Performance rules:** 60fps on a mid-range Android in the Reddit app; animate only `transform`/`opacity`; pause off-screen animation; follow `prefers-reduced-motion` (keep the expressions, drop the shake and particles).
- **Sound (stretch goal):** tumbler clicks, coin jingles, captain grunts and laughs, parrot squawks, muted by default.

---

## 5. Screens and flow

1. **Feed preview (inline post):** a still of the captain on his chest + "Lock #47 · 1,296 possibilities left · 12 guesses so far" + a **Play** button.
2. **First-time onboarding:** the captain explains Exact and Close in 3 short animated beats, then offers the **Practice Lock**.
3. **Main game:** the captain (top), the lock with tumblers, the symbol picker, the shared board, the Possibilities Left counter, and "Guesses left: ●●○".
4. **Out of guesses:** the board stays live (watch the captain react to others), "Next lock in 7h 12m".
5. **Cracked:** the chest-open sequence → results card (guesses to crack, time, Cracker, Key Clue, your best guess, streak) → share button.
6. **Lock held:** the captain's victory jig → code reveal → "Tomorrow's chest opens in…".
7. **Practice Lock (solo):** unlimited guesses on a private code, with captain coaching. **This is what a judge playing alone experiences.**

---

## 6. Architecture

### Folder structure

```
one-lock/
├── devvit.json
├── src/
│   ├── client/                     # React (runs in the Reddit webview)
│   │   ├── main.tsx
│   │   ├── App.tsx                 # screen router: preview / onboarding / game / results / practice
│   │   ├── components/
│   │   │   ├── Captain.tsx         # loads the Rive file, exposes setTension / setFocus / react(event)
│   │   │   ├── Lock.tsx            # tumblers + pins
│   │   │   ├── SymbolPicker.tsx
│   │   │   ├── Board.tsx           # shared guess list, live rows
│   │   │   ├── PossibilityCounter.tsx
│   │   │   ├── ResultsCard.tsx
│   │   │   └── Onboarding.tsx
│   │   ├── animation/
│   │   │   ├── captainDirector.ts  # maps game events → captain inputs (single source of truth)
│   │   │   └── effects.ts          # coins, shake, chest-open sequence
│   │   ├── hooks/
│   │   │   ├── useLock.ts          # init + submit guess
│   │   │   └── useRealtimeLock.ts  # connectRealtime subscription
│   │   ├── practice/practiceEngine.ts  # client-only solo mode (uses shared logic)
│   │   └── assets/                 # captain.riv, symbol art, sfx
│   ├── server/                     # Express
│   │   ├── index.ts                # routes
│   │   ├── routes/
│   │   │   ├── api.ts              # GET /api/init, POST /api/guess
│   │   │   ├── scheduler.ts        # /internal/scheduler/new-lock, /internal/scheduler/reset
│   │   │   └── triggers.ts         # /internal/triggers/app-install
│   │   ├── services/
│   │   │   ├── lockService.ts      # create lock, store secret, advance tumbler
│   │   │   ├── guessService.ts     # validate, evaluate, limit, credit, broadcast
│   │   │   ├── candidates.ts       # candidate filtering + bitset storage
│   │   │   ├── creditService.ts    # Key Clue, Cracker, streaks
│   │   │   └── redditService.ts    # post creation, auto-comment, flair, snoovatar
│   │   └── redisKeys.ts
│   └── shared/                     # used by client AND server
│       ├── types.ts                # Symbol, Guess, Feedback, LockPublicState, API + realtime types
│       ├── evaluate.ts             # evaluateGuess(code, guess) → { exact, close }
│       ├── difficulty.ts           # weekday → { slots, symbols, tumblers }
│       └── reactions.ts            # elimination ratio → reaction tier (same thresholds everywhere)
└── tests/                          # evaluate, candidates, credit
```

### devvit.json (outline: check against the current schema before building)
- **Post entry** pointing to the built client.
- **Permissions:** `redis: true`, `realtime: true`, `reddit: { enable: true }` (app account submits the daily post and the crack comment; add `asUser` scopes only if needed).
- **Scheduler tasks:**
  - `new-lock` → `/internal/scheduler/new-lock`, cron daily (e.g. `0 12 * * *` = 12:00 UTC, a good time for US and Europe; pick the final time later).
  - `reset` → closes yesterday's lock, posts "the lock held" if unsolved, resolves streaks.
- **Triggers:** `onAppInstall` → creates the first lock immediately so a new subreddit isn't empty.

### Server is the authority
- **The secret code never leaves the server.** The client only ever gets public state.
- **POST /api/guess** flow:
  1. Authenticate the user (Devvit middleware) and load today's lock.
  2. Reject if the user has 0 guesses left, the guess is malformed, or the same guess was already made.
  3. `wasWasted = !candidates.has(guess)` (checked against the candidate set *before* this guess).
  4. `feedback = evaluateGuess(code, guess)`.
  5. Filter candidates → `remainingAfter`; `eliminated = 1 − after/before`.
  6. Update Key Clue if this is the best so far; check for crack / tumbler advance.
  7. Save everything **atomically** (Redis transaction) so two guesses at once can't corrupt state.
  8. `realtime.send(lock channel, GuessAdded{...})`, then return the result to the guesser.
- **Candidates:** stored as a **bitset** per tumbler (262,144 codes = 32 KB), so each guess is one filtering pass. That stays well inside the 30s request limit.

### Redis keys

| Key | Type | Contents |
|---|---|---|
| `lock:{postId}:meta` | hash | date, slots, symbols, tumblers, currentTumbler, status, openedAt, crackedAt |
| `lock:{postId}:t{n}:code` | string | secret code (server only) |
| `lock:{postId}:t{n}:candidates` | string (bitset) | remaining possible codes |
| `lock:{postId}:guesses` | list | JSON guess records in order |
| `lock:{postId}:guessset` | set | guesses already made (blocks duplicates) |
| `lock:{postId}:used` | hash | userId → guesses used |
| `lock:{postId}:credit` | hash | crackerId, keyClueId, keyClueRatio |
| `user:{userId}:streak` | hash | current, best, lastDate |
| `sub:{subId}:current` | string | today's lock postId |
| `sub:{subId}:history` | sorted set | past locks by date (for stats) |

### Realtime messages (channel per lock: `lock_{postId}`)
- `guess_added` → `{ guess, feedback, user, snoovatarUrl, remainingBefore, remainingAfter, reactionTier, wasted, isKeyClue }`
- `tumbler_cracked` → `{ tumbler, crackerUser, nextTumbler }`
- `chest_cracked` → `{ crackerUser, keyClueUser, totalGuesses, durationMs, code }`

The client feeds every message into `captainDirector`, which is the **only** place game events become animation. That keeps the captain consistent everywhere.

### Platform limits to design around
- Server request: max 30s · payload 4 MB · response 10 MB · HTML/CSS/JS only.
- Keep the client bundle small. Lazy-load the captain `.riv` and sound after first paint.
- **To verify early:** Rive/WASM in the webview, the user-flair API and the mod permissions it needs, the snoovatar URL API, and inline vs. expanded post behaviour on mobile.

---

## 7. Reddit features (bonus points)
- **Flair:** Cracker / Key Clue (daily) and streak badges. Needs the app installed by a mod with flair permissions.
- **Auto-comment on crack:** "☠ Chest cracked in 23 guesses (41 min) by u/yaa_plays. 🔑 Key Clue: u/redditor99 (41 → 9). Tomorrow's chest: 6 slots, 8 symbols. Good luck, matey."
- **Snoovatars** next to every guess on the board.
- **Community-designed locks (stretch goal):** mods can queue a custom code and theme for special days.

---

## 8. Build schedule (Nov 24 – Dec 8)

| Date | Focus | Done when |
|---|---|---|
| **Tue Nov 24** | Devvit CLI + template, deploy "hello" to a test subreddit. **Rive-in-webview spike.** Captain concept sketches. | A post runs on Reddit; know whether Rive works |
| **Wed Nov 25** | `shared/`: evaluate, difficulty, reactions + unit tests. Candidate bitset. | Tests pass for all 7 difficulty levels |
| **Thu Nov 26** | Server: `/api/init`, `/api/guess`, Redis keys, guess limits, duplicate block, transaction | Guesses saved and evaluated correctly via curl/devtools |
| **Fri Nov 27** | Client: symbol picker, lock, board, counter (basic styling) | Full game playable end to end |
| **Sat Nov 28** | Realtime board, wasted-guess detection, Key Clue, tumblers | Two accounts see each other's guesses live |
| **Sun Nov 29** | Scheduler: daily post + reset, app-install trigger | New lock posts itself on schedule |
| **Mon Nov 30 – Wed Dec 2** | **Captain:** final art, rig, state machine (tension blend, focus, all reactions), `captainDirector` | Captain reacts correctly to every event in the table |
| **Thu Dec 3** | Reddit features: flair, auto-comment, snoovatars, streaks | Cracking a lock posts the comment and sets flair |
| **Fri Dec 4** | Onboarding + Practice Lock + results card + out-of-guesses screen | A new player understands the game with no explanation |
| **Sat Dec 5** | UI animation pass (tumblers, odometer, chest open, coins, sky), mobile performance, reduced motion | 60fps on a mid-range Android |
| **Sun Dec 6** | Playtest with 10–20 friends, fix bugs, balance difficulty | No blocking bugs; friends come back the next day |
| **Mon Dec 7** | **Seed the demo post** (half-cracked board), screenshots/video, Devpost write-up, dev survey. **Submit.** | Submitted |
| **Tue Dec 8** | Buffer only. Deadline 6 PM PST / 2 AM Accra. | — |

### If you fall behind, cut in this order
1. Sound
2. Community-designed locks
3. Tumblers (keep 1 lock per day; shrink Sat/Sun difficulty)
4. Snoovatars on the board
5. Streak flair (keep the streak on the results card)

**Never cut:** the captain's tension blend + core reactions, the Practice Lock, the seeded demo post. Those are what judges will remember.

---

## 9. Judging checklist

| Criterion | How One Lock meets it |
|---|---|
| **Delightful UX** | Live animated captain, satisfying tumbler/coin feedback, clear 3-guess loop, onboarding by the captain |
| **Polish** | Hand-designed character and icons (not generic AI look), 60fps, follows Devvit Rules, clear end states |
| **Reddit-y** | Only works with a community; every guess is shared; credit for clever play; comment discussion; flair; its own pirate identity (not about Reddit itself) |
| **Daily Content** | New chest every day, weekly difficulty curve, tumblers, "the lock held" days, streaks |

### Judge experience (judges may play the demo alone)
- The demo post is **already half-cracked** by real playtesters, so the board, counter and captain are mid-drama.
- A judge's 3 guesses visibly move the counter and trigger reactions.
- The **Practice Lock** gives them unlimited solo play right away.

---

## 10. Submission checklist
- [ ] App uploaded; listing on developers.reddit.com (kept private, **not** submitted for App Review)
- [ ] Demo subreddit created, app installed, flair permissions granted
- [ ] Demo post live with a seeded board
- [ ] Devpost: description, screenshots, 1–2 min gameplay video, links
- [ ] Developer satisfaction survey completed (Feedback award)
- [ ] Tested on Reddit iOS, Android and desktop web

---

## 11. Open decisions
- [ ] Captain's final name and look
- [ ] Vector (recommended) vs. pixel art for the captain
- [ ] Keep the Gold Coast touch (Akan gold weights, kente lining)?
- [ ] Daily reset time (proposed 12:00 UTC)
- [ ] Final game name: *One Lock*, *The Captain's Chest*, *Crack the Chest*, *Ironlock*