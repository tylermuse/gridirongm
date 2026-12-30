# BS College Football: build spec for Claude Code

Written 2026-12-01 against `origin/main` at `81d78532` (PR #772). Paths, line counts and symbol names are from that commit. If something has moved, trust the code over this file and say so in your PR.

Revised 2026-12-01 after the Phase 0 spike, and again the same day when Tyler approved real school and player names (section 2, decision 4, open question A). The measurements behind every change marked "(spike)" are in `docs/college/SPIKE-RESULTS.md`.

> **Update, 2026-12-29:** steps 1 to 7 are done. Build from [`NEXT-BUILD.md`](NEXT-BUILD.md), which has the current status, the order for what is left, and corrections to this file. Where they differ, that file wins. The main corrections: redshirts no longer exist (players get five seasons in five years), BS Football's draft import already has a Replace option, and the 2026 season uses the 12-team playoff.

## 1. What this is and why

A college football program sim, shipped as a third app in this monorepo next to BS Football (repo root) and BS Hoops (`apps/bs-basketball`). The player coaches one program through seasons: recruits high schoolers, works the transfer portal, develops players, chases a playoff, and sends players to the pros.

It is the most-requested thing in the BS Sports Discord. Two things make it worth building rather than being just another sim:

1. **The bridge.** Draft-eligible players leave the college game as a draft class that BS Football imports. The quarterback you signed as a three-star shows up in your NFL league's draft with the career he actually had in your college league. Players have asked for exactly this ("play a year in college mode then export the file for our draft class").
2. **Reuse.** The football sim, play-by-play, Live Coach and the 3D chase-cam sim already exist and are league-agnostic at the function level. BS Hoops had to write a sim from scratch; this game does not.

BS Hoops draws a small fraction of BS Football's traffic, so assume most of this game's value is what it does for BS Football. That is why the bridge ships in the first playable milestone instead of as a late add-on.

### Done means (public beta)

- New league generates in under 5 s; pick a program; play 20 seasons without breaking a budget in section 10.
- Full yearly loop: 12-game season, rankings, postseason, awards, departures, portal, signing day, development.
- Recruiting that asks for real decisions every week (section 8.2). This is where the game will be judged, so it gets the most design care.
- Live games with play-by-play and the 3D sim, the same experience as BS Football.
- "Export draft class" in the college game and "Import from BS College Football" in BS Football, by file and by signed-in account.

## 2. How to work in this repo

- **Branch from `main`, in a worktree.** Tyler's checkout is usually on a feature branch with uncommitted work. Use a git worktree (`.claude/worktrees/` is gitignored for this) and leave his working tree alone.
- **One PR per numbered item in section 7.** Name branches `refactor/sport-football-<slug>` for extraction and `feat/college-<slug>` for the new app. Open the PR and stop: Tyler merges, and production deploys from `main`. If an earlier PR is still unmerged, stack on it and say so in the description.
- **Stop and report at the gates** marked in section 7 (after the spike, after extraction, before any Supabase migration is applied, before anything touching Stripe). At a gate, write up what you found with numbers and wait.
- **Read `CLAUDE.md`.** The help-sheet rule applies to the new app too: create `apps/bs-college-football/src/lib/feedback/helpSheet.ts`, add it to `scripts/check-help-sheet.mjs`, and keep it true in every PR that changes something a player sees.
- **CI** (`.github/workflows/ci.yml`) lints changed TS files and builds. `npm test` runs vitest over `tests/**/*.test.ts` (231 files). Both must pass on every PR.

### Rules that protect BS Football

BS Football is live with paying subscribers and saves in the wild. The extraction work in Phase 1 touches its imports, so:

- Extraction PRs move code and change import paths only. No logic changes, no renames of exported symbols, no "while I'm here" cleanups. Behavior changes get their own PR.
- Do not bump `SAVE_VERSION`, change `AUTOSAVE_KEY`, or alter the shape of anything persisted (`src/lib/engine/store.ts`). An existing save must load and play after every PR.
- Leave thin re-export shims at the old paths (`src/lib/engine/simulate.ts` becomes `export * from '@bs/sport-football/sim/simulate'`, and so on) so the 231 test files and the app keep their imports. Removing shims is a later, separate cleanup.
- Prove equivalence, don't assume it. The sim calls `Math.random()` directly, so before moving anything add a test that replaces `Math.random` with a seeded PRNG, runs a few hundred `simulateGame` and `simulatePlayByPlay` games, and snapshots the results. The same snapshot must pass after the move. Two things a `Math.random` stub does not cover (spike): `generatePlayer` takes ids from `crypto.randomUUID()` (`playerGen.ts`), and `randomName` keeps a module-level set of used names (`src/lib/data/names.ts`), so the random sequence depends on how many players the process has already made. Pin the ids and call `resetUsedNames()` in the test setup. (`tests/unit/mockDraftData.test.ts` shows a seeded generator, but it passes it as an `rng` argument; it does not stub `Math.random`.)
- Browser-check BS Football after extraction: load an existing save, sim a week, watch a live game with the 3D sim on, run a draft pick. `docs/QA-3D-SIM.md` has the 3D checklist.

### Rules for new college code

- **Inject randomness.** Every new engine function takes an `rng: () => number`. No bare `Math.random()` in `apps/bs-college-football/src/lib`. This is what makes the 20-season soak test and balance work reproducible.
- **Pure engine, thin store.** Follow BS Hoops (`leagueStore.ts` is 2,042 lines) and not BS Football (`store.ts` is 12,200). League logic lives in pure modules that take state and return state; the Zustand store only wires them to the UI and persistence.
- **Real names are allowed. Marks are not.** Tyler decided on 2026-12-01 that the college game may ship real school names and real player names, as plain text. That covers names only: still never add a school logo, wordmark, mascot art or a player's photo or likeness, anywhere, including seed data, tests, blog copy and screenshots. On 2026-12-30 he added coaches: a new league starts with the real head coach at every program and his real assistants where they are known (`lib/data/coaches.json`, built by `scripts/college/build-college-coaches.mjs` from CFBD and Wikipedia). Coach ratings stay generated, as there is no basis for rating real people. Keep every real name in data files (programs, rosters), never in engine code, so a league can still be generated with fictional names.
- **Licensed assets stay out of git** (mocap clips and model sources are gitignored for a reason).
- **Light theme by default.** Reuse BS Football's tokens (`src/app/globals.css`; dark is opt-in through `data-theme`). No black-background dark designs on new surfaces.

## 3. Decisions

### Made (these are defaults; if one looks wrong once you're in the code, raise it instead of working around it)

| # | Decision | Why |
|---|---|---|
| 1 | Separate app at `apps/bs-college-football`, not a mode inside BS Football | `store.ts` is 12,200 lines and salary/cap/contract logic appears in 85 files under `src/`. College has none of that. |
| 2 | Share the sim by extracting it into `@bs/sport-football`, not by copying | The sim and 3D layer are tuned weekly. A copy means doing that work twice forever. |
| 3 | The player is the head coach of one program; one human program per league | Matches the request and keeps recruiting single-player. |
| 4 | Real school names and real player names may ship (Tyler, 2026-12-01; this reverses the original "all players are generated"). The league generator must still be able to build every program and player from nothing | A real roster needs a source and upkeep that do not exist yet (open question A), recruits and every later class are generated anyway, and the engine and tests need a league that does not depend on a data file. |
| 5 | 138 programs, 10 conferences plus 2 independents, sized like FBS in 2026 | Scale is part of the appeal. Membership is data, not code. |
| 6 | 85 players per program by default (`rosterLimit` in league settings; the real limit is 105). Real rosters (99 to 188 players) are cut to 85 at league creation: a fixed position quota (5 QB, 6 RB, 11 WR, 5 TE, 15 OL, 12 DL, 10 LB, 10 CB, 7 S, 2 K, 2 P), best generated OVR kept, generated walk-ons where a position is short, cut players dropped (Tyler, 2026-12-01) | Save size and UI sanity. Configurable. |
| 7 | Same 0-99 rating scale and the same 13 rating keys as BS Football | A college senior's ratings are his rookie ratings. The bridge needs no translation, only a safety re-map (section 9). |
| 8 | Postseason format is data. Default is the 24-team format that starts in 2027; the 12-team format is selectable | The real format changes next season. |
| 9 | Money is one annual NIL budget per program with one-year allocations. No contracts, cap, trades or draft picks | Keeps the college economy legible and avoids porting NFL cap code. |
| 10 | Shared Supabase project and the existing `cloud_saves` table, slots prefixed `bs-college:` | Hoops already does this with `bs-hoops:`. |
| 11 | Premium mirrors BS Football's gates (3D quota, show audio). No new paid gates | Pricing changes are Tyler's call. |
| 12 | Ids for players, programs and games are short and league-local (a counter in base 36). A uuid is minted only when a player is exported in a draft class (spike) | Uuids are random hex and do not compress. They took the 10-season cloud snapshot from 2.4 MB to 6.9 MB gzip. |
| 13 | The sim is handed the dressed roster, about 49 players, never all 85 (spike) | The sim averages line play over every lineman it is given and writes a stat line for every player it is given. A two-deep fixes the first, halves the weekly stat write and is a third faster, with the same scoring. |

### Open (need Tyler; none of these block Phases 0-2)

| | Question | What to do until answered |
|---|---|---|
| A | Real rosters: the source is CollegeFootballData (CFBD), built by `scripts/college/build-college-roster.mjs` (PR #781; needs `CFBD_API_KEY`) and packed into the app by `scripts/college/pack-roster.mjs`. The packed 2026 roster is committed (`apps/bs-college-football/src/lib/data/roster.json`) and new leagues start from it (Tyler, 2026-12-01). The first live run on 2026-12-01 gave 138 programs and 15,481 players. Still for Tyler: how often to refresh; whether bowl and award names are real too (conference names are real: Tyler, 2026-12-01; coaches are real: Tyler, 2026-12-30); and whether the draft-class export (section 9) is acceptable under CFBD's terms, which permit commercial use but bar offering API data "as a standalone dataset or bulk download" and grant no rights to player names | Load the built roster in-app only: no public download button for it, unlike the NFL files. Keep the generator working for recruits, later classes, tests and anyone starting a fictional league. Use real school names in the programs data file, keep every identity string in data, support in-game rename (BS Football has `renameTeam`) and importing a team file. Ask Tyler before adding real bowl or award names. |
| B | Product name and domain | Working title "BS College Football". Don't hardcode the name outside one config module. |
| C | Vercel project and env vars for the new app | Mirror `apps/bs-basketball/vercel.json`. List every env var the app needs in the scaffold PR description. |
| D | Is Premium one subscription across all games? | The code uses a single `NEXT_PUBLIC_STRIPE_PREMIUM_PRICE_ID` and shared billing in `@bs/core/billing`, which suggests yes. Confirm before building any upsell. |
| E | Supabase migration for account-linked draft classes | Write the migration file under `supabase/migrations`. Tyler applies it. |

## 4. Architecture

```
packages/
  core/                  platform: auth, billing, cloud saves, analytics, feedback, storage (unchanged)
  sport-football/        today a 14-line stub. Becomes the rules of play shared by both football apps:
    src/types/           Position, SubPosition, PlayerRatings, PlayerStats, SimPlayer, SimTeam, RuleSet
    src/sim/             simulate, playByPlay, liveCoachEngine, returns, outOfBounds, specialTeams,
                         lineup, defensiveLooks, gameRead, qbTierPyramid, scorebugSituation
    src/field/           formations, animations, fieldState (from src/lib/game)
    src/players/         POSITION_WEIGHTS, recalculateOvr, generatePlayerCore, combine stats, names
    src/sim3d/           liveSim3d bridge (message types, toSimPlay)
  sport-basketball/      unchanged
src/                     BS Football: NFL league rules (cap, contracts, draft, trades, the store).
                         Imports @bs/sport-football through shims at the old paths.
apps/
  bs-basketball/         unchanged; the template for app shell, vercel.json, cloud sync wiring
  bs-college-football/   new: college league rules, recruiting, portal, store, persistence, UI
```

Notes:

- `@bs/core/adapter` (`SportAdapter`, `BaseLeagueState`) is shaped around pro leagues: contracts, picks, cap. Hoops uses it. Don't force college state into it; use a type from it only where it fits as written.
- The sim must be handed the dressed roster (decision 13). `simulatePlay` averages `olPower` and `dlPower` over every OL and DL in the array, `simulateGame` stamps `gamesPlayed` on every available player in it, and every OL in it gets a snap and a pass block on every play. Put the two-deep selection in one helper in the college app and use it for every sim call.
- The sim only needs a small part of `Player` and `Team`. A grep of the sim files finds these reads: player `id, position, subPosition, ratings, injury, playingThroughInjury, onIR, retired, personality, firstName, lastName, age, teamId`; team `id, abbreviation, depthChart, baseFormation, practiceSquad`. Define `SimPlayer` and `SimTeam` as those structural subsets and narrow the sim's parameter types to them. BS Football's `Player` and the new `CollegePlayer` then both satisfy the sim without either knowing about the other. Let `tsc` confirm the exact field list.
- Three couplings to cut during extraction:
  - `liveCoachEngine.ts` imports the type `PlayCallType` from `@/components/game/PlayCallMenu`. Move the type into the package.
  - `playerGen.ts` imports `estimateSalary` from `./salary`. Split `generatePlayer` into a core (bio and ratings, in the package) and an NFL wrapper that adds the contract (stays in `src/`).
  - `liveSim3d.ts` imports `@/lib/portraits/*`. Move the portrait pool with it or inject it.
- The 3D sim is a standalone page (`public/chase-cam/index.html`, about 25 MB with player models) driven over `postMessage` by `src/components/game/LiveSim3D.tsx`. It identifies a team by abbreviation, name and two colors, so it works for college as is. It must be same-origin with the app, so the college app needs its own copy in `public/`: add a sync script that copies `public/chase-cam` into `apps/bs-college-football/public/chase-cam` on `predev` and `prebuild`, and gitignore the copy. Keep one source of truth, and keep the `SIM_BUILD` cache-bust constant shared.

## 5. What already exists

Read these before designing anything new. Most of the college systems have a working cousin in BS Football.

| Need | Where it lives today | How to use it |
|---|---|---|
| Quick game sim | `src/lib/engine/simulate.ts` (`simulateGame`, `teamPower`, `getMatchupWinProbability`, `generateBettingLine`) | Extract. Tuned for NFL scores and 9 possessions a side; college needs retuning through `RuleSet`, not edits to NFL behavior. Known gaps (spike): it has no home-field term and never reads its coach-bonus arguments, although `generateBettingLine` prices in 3 points of home field; games can end tied; its overtime is a coin flip; possessions and the 21-point bench rule are local constants. |
| Play-by-play and live games | `playByPlay.ts` (`simulatePlayByPlay`, `resimulateFromPoint`), `liveCoachEngine.ts`, `defensiveLooks.ts`, `gameRead.ts`, `returns.ts`, `outOfBounds.ts` | Extract. Two-minute warning, overtime and two-point logic are in `playByPlay.ts`. |
| 3D live sim | `public/chase-cam/`, `src/lib/engine/liveSim3d.ts`, `src/components/game/LiveSim3D.tsx`, `docs/QA-3D-SIM.md` | Reuse whole. Don't change camera behavior. |
| Player generation and ratings | `playerGen.ts` (`generatePlayer`, `recalculateOvr`, `POSITION_WEIGHTS`, `generateCombineStats`, `generateCollegeStats`, `generateDraftClass`) | Extract the core. `generateDraftClass` documents the draft talent curve the bridge maps onto. |
| Development and aging | `development.ts` (`developPlayers`, `POSITION_AGING`) | Pattern only. College needs its own curve for ages 18-23, where growth is steep and uneven. |
| Scouting with uncertainty | Store actions `scoutPlayer`, `filmReviewPlayer`, `inPersonEvalPlayer`, `fullEvalPlayer`; `computeScoutingData` in `store.ts`; `scoutingReport.ts`; `draftScoutEval.ts` | The model for recruit evaluation: a hidden true rating, a noisy public rank, and tiers of scouting that narrow the error. |
| Pursuit with limited points | `pursuitState` on `LeagueState` (points, intel reports with priority, willingness, competing teams, market heat), `negotiation.ts`, and `FA_PURSUIT_SYSTEM.md` / `FA_PURSUIT_REDESIGN.md` in the repo root if present | The skeleton for recruiting and the portal. |
| Coaching staff | `coaching.ts`, `src/app/staff`, `src/app/coach/[id]` | Adapt. Coordinators and position coaches with development effects carry over. |
| Mood, discipline, suspensions | `discipline.ts`, mood fields on `Player`, `tradeRequests.ts` | Mood drives portal entries the way it drives trade requests. |
| Awards, records, history | `awards.ts`, `records.ts`, `achievements.ts` | Adapt. Use generic award names (decision A). |
| Broadcast, recaps, show | `gameBroadcast.ts`, `pregameShow.ts`, `halftimeShow.ts`, `recap.ts`, `social.ts`, `debate.ts`, `aiSpotlight.ts`, `src/lib/spotlight/*` | Later phase. Templates and prompts need college rewrites; the plumbing carries over. |
| Platform | `packages/core`: Supabase client and server, cloud saves, billing, analytics, feedback, podcast | Use as is. |
| App shell | `apps/bs-basketball` (`package.json`, `vercel.json`, `src/lib/persistence/cloud.ts`, `src/lib/store/leagueStore.ts`) | The template for a new workspace app. |
| Draft-class import in BS Football | `importDraftClass` in `store.ts`, `ImportedProspect` in `src/types/index.ts`, the import modal in `src/app/draft/page.tsx` | The receiving end of the bridge. `Player` already has `college`, `collegeStats`, `heismanWinner`, `heismanFinalist`, `combineStats`, `height`, `weight`. |

Not reusable (leave in `src/`, don't port): `salary.ts`, `negotiation.ts` internals, `draftAI.ts`, `draftPicks.ts`, `expansionDraft.ts`, `schedule.ts` (hard-requires 32 teams and 17 games; its fallback scheduler is NFL-shaped too), trades, franchise tags, practice squad, IR, and nearly all of `store.ts`.

One thing that is not what you might assume: BS Hoops' Dexie layer (`apps/bs-basketball/src/lib/persistence/db.ts`) stores each league as a single JSON string. That is fine for 450 players. It is not the model for this game (section 6.2).

## 6. Data model

### 6.1 Shapes (a starting sketch; refine in the PR)

```ts
type ClassYear = 'FR' | 'SO' | 'JR' | 'SR';

interface CollegePlayer {           // satisfies SimPlayer
  id: string;                       // short and league-local (decision 12)
  firstName: string; lastName: string;
  position: Position; subPosition?: SubPosition;
  age: number;
  ratings: PlayerRatings;           // same 13 keys + overall as BS Football
  potential: number;
  teamId: string | null;
  classYear: ClassYear;
  redshirted: boolean;              // has used the redshirt year
  seasonsPlayed: number;            // seasons of competition used
  homeState: string;
  stars: 2 | 3 | 4 | 5;             // recruiting rank as a prospect; never changes
  recruitRank?: number;
  injury: { type: string; weeksLeft: number } | null;
  mood: number;                     // drives portal entry
  personality?: PersonalityTrait;
  discipline?: number;
  nil?: number;                     // this season's allocation, in $K
  exportId?: string;                // uuid, minted the first time he is exported in a draft class
  jerseyNumber?: number;
  height?: string; weight?: number;
  awards?: { award: string; season: number }[];
  draftGrade?: number;              // set when eligible; drives declaration and export rank
}

interface Program {                 // satisfies SimTeam
  id: string;
  school: string; nickname: string; abbreviation: string;
  primaryColor: string; secondaryColor: string;
  conferenceId: string;
  state: string;                    // recruiting geography
  prestige: number;                 // 0-100, moves slowly with results
  facilities: number; academics: number; fanbase: number;
  nilBudget: number;                // annual, in $K
  depthChart: Record<Position, string[]>;
  baseFormation?: '3-4' | '4-3' | 'Nickel';
  coaches: Coach[];
  rivals: string[];
  // no `record` here: standings live in their own table, so a week of games
  // does not rewrite 138 depth charts (676 KB in the spike)
}

interface Recruit {                 // lives only until signing day
  id: string;
  player: Omit<CollegePlayer, 'teamId' | 'classYear'>;   // true ratings, hidden from the UI
  stars: 2 | 3 | 4 | 5; nationalRank: number;            // public, noisy
  priorities: Record<'playingTime' | 'proximity' | 'prestige' | 'nil' | 'coachStability' | 'proPipeline', number>;
  considering: { programId: string; interest: number }[]; // capped at ~12 programs
  committedTo: string | null;
  signed: boolean;
}
```

Stats do not live on the player record. Keep `playerSeasonStats` keyed by `[playerId+season]`, storing only non-zero fields, so a week of games rewrites small stat rows and leaves the 11,700 player rows untouched. With a 49-man dressed roster that is about 6,800 stat rows a week; in the spike, handing the sim all 85 rewrote all 11,730 every week (1.8 MB).

What the real roster gives and what it does not (first CFBD run, 2026-12-01; details in PR #781):

- **Has:** name, position, height and weight, home state, recruiting stars for 9,982 of the 15,481 players (the rest default to 2 stars).
- **Roster size:** 99 to 188 players per program, median 110. Decision 6 keeps 85, so league creation has to cut each program to the limit (or the limit goes up: 15,481 players is 1.3 times the 11,730 the spike measured, and save sizes scale with it).
- **No ratings or potential.** Generate them from position, stars, class year and program prestige with `generatePlayerCore`'s pieces.
- **Class year is estimated**, from a player's first FBS season and his recruiting class, because the source marks nearly everyone as a first-year. Redshirts are invisible and a transfer up from FCS reads as a freshman.
- **Sub-positions are thin** (74 of 2,666 linemen are labelled tackle, guard or center; no inside/outside linebacker or free/strong safety split). Use `classifyTeamSubPositions` from `@bs/sport-football/types`.

Names: `randomName` in BS Football has 43,780 combinations and a module-level used-names set. A college league has 11,730 players on day one and adds about 3,150 a year, so that pool runs out around season 11. The college generator needs a larger name pool and per-league (not per-process) duplicate tracking.

### 6.2 Persistence

The scale is the biggest technical risk in this project: 138 programs x 85 players is about 11,700 rostered players against BS Football's 1,696, and 69 games a week against 16. BS Football serializes the whole league into one IndexedDB value on every autosave, and on 2026-11-10 two leagues that had grown to 90-108 MB took the database down when they synced, which is why `MAX_CLOUD_PAYLOAD_CHARS` in `packages/core/src/supabase/cloudSaves.ts` is 20 MB. Reusing that model at 7x the players is not an option.

- **Local:** Dexie database `bs-college` with real tables: `leagues` (meta), `programs`, `standings`, `players`, `playerSeasonStats`, `games`, `boxScores`, `recruits`, `boards`, `history`. All keyed by `leagueId` plus their own id. Writes are per table and per dirty row (`bulkPut`), never a whole-league blob.
- **In memory:** normalized maps (`Record<id, T>`) plus per-team roster indexes. BS Football's store does `players.filter(...)` and `teams.find(...)` hundreds of times; at this size those scans add up, so index from the start.
- **Games:** full box scores for the user's games and for playoff games, current season only (a full `GameResult` is about 15 KB). Everything else keeps a compact line (score, a few team totals, top performers by id), kept for three seasons; older seasons keep only what `history` records. Unbounded, game history was the largest part of the spike's 10-season snapshot.
- **Old data:** graduated players who were never drafted and never won an award drop to a one-line career summary after a season. Unsigned recruits are deleted after signing day.
- **Cloud:** a compressed snapshot through the existing `encodeSave` / `pushCloudSave`, slots `bs-college:index` and `bs-college:<leagueId>`, with a test that fails if a 10-season league's snapshot exceeds the budget in section 10. Measure the string `encodeSave` returns: it is base64, a third larger than the gzip, and `MAX_CLOUD_PAYLOAD_CHARS` is checked against that string.

Spike numbers for this design with decisions 12 and 13 applied and game history bounded as above: 1.9 MB gzip (2.5 MB uploaded) at 10 seasons, 22 MB of JSON locally at 20 seasons (about 40 MB on disk, estimated). Without them it was 6.9 MB gzip at 10 seasons and 85 MB on disk at 20, over both budgets. For comparison, BS Football's full `Player` shape with its keep-retired-players rule was 184 MB of JSON at 10 seasons.

## 7. Phases and PRs

### Phase 0: scale and balance spike (no PR to `main`) — GATE — DONE 2026-12-01

Results and recommendation: `docs/college/SPIKE-RESULTS.md`. Outcome: go, with the changes now folded into this file. The original brief follows.

Branch `spike/college-scale`. A throwaway script or vitest file that uses the existing engine as is:

1. Generate 138 teams x 85 players with a college-like rating spread (elite programs' starters around 68-80 OVR, bottom programs' starters around 48-60).
2. Sim a 12-game season with `simulateGame`. Record wall time per week.
3. Serialize the league two ways, with BS Football's full `Player` and with the slim `CollegePlayer` above, raw and gzipped, at seasons 1, 5 and 10 with realistic turnover.
4. Report scoring: points per team per game, margin by rating gap, upset rate by rating gap, share of shutouts and 60-point games.

Write the numbers to `docs/college/SPIKE-RESULTS.md` on the spike branch with a recommendation, then stop. What Tyler needs from this: do the section 10 budgets hold, and does the sim produce believable college scores from lower ratings, or does it need a rating offset or retune in `RuleSet`?

### Phase 1: extract `@bs/sport-football` — GATE after item 4

1. **Seeded snapshot tests** for `simulateGame`, `simulatePlayByPlay` and the Live Coach engine against current `main`, plus one for `generatePlayer` / `generateRoster` so the split in item 4 is held to the same output. Pin ids and reset the used-names set (section 2). No code moves yet.
2. **Types.** Move football-of-play types (`Position`, `SubPosition`, `PlayerRatings`, `PlayerStats`, `emptyStats`, the sub-position classifiers, `JERSEY_RANGES`) into the package. `src/types/index.ts` re-exports them. Add `SimPlayer` and `SimTeam`.
3. **Sim modules** listed in section 4 move to the package with shims at the old paths. Cut the `PlayCallType` coupling.
4. **Players and 3D bridge.** Split `generatePlayer`; move ratings math, names, combine stats; move `liveSim3d.ts` and make `LiveSim3D` importable by both apps; add the chase-cam sync script.

Acceptance for each: `npm test` green with no test logic changed, snapshot tests byte-identical, root app and `apps/bs-basketball` both build, BS Football browser check passes.

5. **`RuleSet`.** A parameter object threaded through the sim with an `NFL` default that reproduces today's behavior exactly (snapshots prove it) and a `COLLEGE` set. Candidates, to be confirmed against the current rulebook before coding: overtime format, two-minute stoppage, clock rules on first downs, two-point success rate, kickoff and touchback spots. From the spike, the quick sim (`simulateGame`) needs these four lifted out of local constants and into `RuleSet`:
   - **Possessions per team.** 9 for `NFL`. `COLLEGE` is 10: on the calibration league 10 gave 27.0 points per team and 11 gave 29.6, over the 26-29 target. (The spike suggested 11 from 85-man rosters and the NFL scoring stall.)
   - **Home-field term.** None today (measured home margin -0.1). `NFL` keeps none so snapshots hold; `COLLEGE` gets 2 to 3 points.
   - **Ties and overtime.** Today 15% of regulation ties stand and the rest are a 55/45 coin flip. `COLLEGE` never ties.
   - **Blowout rest.** Today every 70+ OVR player is benched in the fourth quarter at a 21-point lead. Lifted into `RuleSet`, but measured to have no effect on the score: it only changes who is credited with garbage-time plays.
   - **Scoring stall.** The real cap on blowouts, found while doing this item: once a team has 28, 35 or 42 points, each later scoring drive is wiped out with a 20 / 35 / 70% chance. `NFL` keeps those tiers. `COLLEGE` starts at 49 (25%) and 56 (50%).

   Done in the item 5 PR for the quick sim only (`packages/sport-football/src/sim/ruleSet.ts`, held by `tests/college/ruleSetCalibration.test.ts`). The live engines (`simulatePlayByPlay`, Live Coach) still play NFL rules; their college rules (overtime format, clock, two-point tries, kickoffs) are a second PR, after the rulebook check above.

   Do not add a rating offset or scale. The spike tried one: +8 lifted scoring to 26.4 but flattened the gap between good and bad teams, where more possessions raised scoring and widened margins together. Possessions alone still leaves top-5 against bottom-20 at a 29-point margin against a 35-point target, so expect a balance pass on top-end separation after this item.

   Fixing BS Football's own missing home edge is a behavior change and gets its own PR and its own decision; it is not part of this item.

### Phase 2: a playable season

6. **Scaffold** `apps/bs-college-football` from the Hoops shell: workspace package, `vercel.json`, light theme, auth, subscription provider, analytics, feedback and help sheet, home page with program picker.
7. **League model and persistence.** Types, Dexie tables, short league-local ids, league generation from the programs data file (real school names; rosters generated from prestige, or loaded from a roster file when one exists), a name pool sized for the league, cloud snapshot, size-guard test.
8. **Schedule and week sim.** The dressed-roster helper (decision 13). 12 games in 14 weeks with two open weeks; conference games plus non-conference; rivalry games pinned late. Standings, program page, player page, box score (reuse BS Football components where they are not store-coupled).
9. **Rankings and postseason.** Weekly Top 25, a committee ranking for the final weeks, conference champions, bracket built from a format config (`cfp24` default, `cfp12`), bowls for other 6-win teams, awards.
10. **Rollover.** Departures (graduation, draft declarations), class-year advance, redshirts, development on the college curve, walk-on fill to the roster limit, prestige drift, new schedule.

Milestone: a 20-season auto-sim soak test passes with no errors and inside the budgets.

### Phase 3: the bridge, early

11. **Export.** Draft grades, declaration logic, and a `bs-draft-class` v1 file (section 9) with a download button on the departures screen.
12. **Import in BS Football.** `importDraftClass` reads v1 natively and keeps the real college stats, awards and flags; adds replace-or-merge; applies the rank re-map. This PR touches BS Football, so the section 2 safety rules apply.
13. **Account link** — GATE (migration). `draft_classes` table with row-level security, push from college on export, "Import from BS College Football" list in BS Football's draft page for signed-in users.

### Phase 4: recruiting, portal, money

14. **Recruit classes.** Generation with geography, stars and noisy ranks; scouting tiers that narrow the error.
15. **The weekly recruiting loop** for the user and a cheaper heuristic for 137 CPU programs (section 8.2).
16. **Signing day and class rankings.**
17. **Transfer portal** as a short day-by-day window after the season (section 8.3).
18. **NIL budget** allocation, retention asks, mood.
19. **Coaching carousel:** CPU firings and hires, coordinators leaving, job offers for the user.

### Phase 5: presentation and launch

20. **Live game page** with play-by-play, Live Coach, and the 3D sim; BS Football's Premium gates.
21. **Show, recaps, news, social** with college templates.
22. **Marketing pages, blog, sitemap, SEO**, modelled on BS Football's `(marketing)` routes.
23. **Balance pass with Discord testers.** Use `simTelemetry`-style capture; fix by tuning data and `RuleSet`, not by special cases.

## 8. Game design

### 8.1 The year

The order below is a game-design order, close to the real calendar but arranged so each step informs the next.

1. **Preseason:** depth chart, redshirt plans, schedule, preseason Top 25.
2. **Regular season, 14 weeks:** each week is one game (or an open week) plus recruiting.
3. **Postseason:** awards, playoff bracket, bowls.
4. **Departures:** graduations and draft declarations. The draft-class export is available here.
5. **Coaching changes.**
6. **Portal window:** about 10 in-game days.
7. **Signing day:** the high school class finalizes.
8. **Development:** class years advance, ratings move, prestige drifts.

Eligibility as config, not constants: seasons of competition (4), years to use them (5), redshirt game threshold (4). Verify the current NCAA rule before locking the defaults; eligibility rules have been under active discussion.

### 8.2 Recruiting (the system that decides whether the game is good)

A tester put it plainly: recruiting and NIL have to be far more dynamic than BS Football's free agency. The failure mode is a spreadsheet where the highest prestige always wins. The target is a weekly puzzle with scarce attention, incomplete information, and rivals who react.

- **Pool:** about 3,200 high school prospects a year (138 programs x roughly 23 signees). Stars and national rank are public and noisy. True ratings and potential are hidden, with boom and bust outcomes the way `draftProfile` works in BS Football.
- **Scarce attention:** a weekly points budget (BS Football uses the same idea for scout points and pursuit points) and a board capped at about 35 prospects. Staff quality raises the budget.
- **Actions:** scout (tiers that narrow the rating range and reveal priorities, like film review, in-person and full evaluation), contact, offer, host a visit (tied to a home game; winning it matters), pitch (choose which strengths to sell), NIL offer.
- **What prospects care about:** six weighted priorities per prospect: playing time (reads your real depth chart at his position), proximity (home state and region), prestige, NIL money, coach stability, and pro pipeline (how many of your players at his position have been drafted, which ties recruiting back to the bridge). Priorities are hidden until scouted. A pitch that matches them lands; one that doesn't is wasted points.
- **The race:** each prospect tracks interest for at most about 12 programs. He narrows to a top list as the season goes, commits when one program leads by a margin, and can decommit or flip after a coaching change, a losing streak, or a better offer. Commits are soft until signing day.
- **CPU programs** recruit under the same rules with a cheap heuristic (need x talent x interest). They must be able to beat the user for players.
- **Design targets** (tune toward these, they are goals and not data):
  - The top programs sign top-10 classes most years, and a well-run mid-tier program can reach the top 25 within three or four seasons.
  - A user at a bottom-tier program can win its conference in three to five seasons of good play, and cannot in one.
  - **The top of the rating scale is squeezed** (decided Dec 30): college ratings share BS Football's scale and sit lower on it, so the 80s and 90s stay for the pros. A rating or potential above 76 keeps 40% of what is above it (84 becomes 79), at league creation, for recruits and in each winter's growth (`TOP_KNEE`, `TOP_SQUEEZE` in `tuning.ts`). The best player in the country is 78 to 81 and 8 to 54 players are above 76 in every season of the 20-season soak on two seeds. Leagues made before this keep their ratings and only grow more slowly at the top.
  - Five-star prospects become stars a bit more than half the time; three-stars produce a steady trickle of stars.
    - Measured (Dec 30, 20 seasons on seeds 2026, 77 and 4242): 70%, 66% and 67% of five-stars, 17 to 20% of four-stars, and 6 to 10 three-stars a class. A star here is a player who is, in some season, among the best 1% of everyone on a roster (about 117 players; that bar is 73 to 75 OVR). A fixed number does not work: 80 OVR is the best 0.1% in this league, and five-stars arrive at 69 on average and leave at about 75, most of them after three seasons. `tests/college/signingTargets.test.ts` checks it.
  - A recruiting week takes two to four minutes when the player wants it to, and has an auto-recruit option when he doesn't.

### 8.3 Transfer portal

A day-by-day window after the season, in the spirit of BS Football's free-agency days. Entry is driven by playing time against expectations, mood, coaching changes and NIL. Portal players are known quantities (real college stats, visible ratings) and cost more NIL than high schoolers, which is the trade-off. Enforce the roster limit at the end of the window.

### 8.4 Money

One NIL budget per program per year, derived from prestige, fanbase and a booster tier, nudged by results. The user allocates it across retention (current players asking for more), portal targets and recruits. Allocations last one season. There is no cap to manage beyond the budget, and no multi-year contracts.

### 8.5 Rankings and postseason

- A weekly Top 25 from results: a rating built from margin-capped results and schedule strength, blended with preseason expectation that decays over the season. The final committee ranking weighs record, schedule strength, head-to-head and conference titles.
- The bracket comes from a format object: field size, automatic bids, byes, home-site rounds. See section 11 for the real 2027 format to encode as `cfp24`.
- Per-conference flag for a title game, because under the 2027 format the power conferences stop playing them.

## 9. The bridge

### 9.1 File format

Version 1 is a superset of what `importDraftClass` already accepts (`firstName`, `lastName`, `position`, `college`, `age`, `overall`, `potential`, `ratings`), wrapped in an envelope. Check the parser in the import modal in `src/app/draft/page.tsx` and keep old files working.

```json
{
  "format": "bs-draft-class",
  "version": 1,
  "source": { "game": "bs-college-football", "leagueId": "…", "leagueName": "…", "season": 2027, "exportedAt": "2027-01-20T00:00:00Z" },
  "draftYear": 2028,
  "prospects": [
    {
      "id": "stable-uuid",
      "rank": 1,
      "firstName": "…", "lastName": "…",
      "position": "QB", "subPosition": "QB",
      "age": 21, "college": "…", "classYear": "JR",
      "height": "6'3\"", "weight": 215,
      "overall": 76, "potential": 86,
      "ratings": { "speed": 0, "strength": 0, "agility": 0, "awareness": 0, "stamina": 0, "throwing": 0, "catching": 0, "carrying": 0, "blocking": 0, "tackling": 0, "coverage": 0, "passRush": 0, "kicking": 0 },
      "collegeStats": { "seasons": 3, "gamesPlayed": 38, "passYards": 9800, "passTDs": 81, "passINTs": 22 },
      "awards": [{ "award": "Player of the Year", "season": 2027 }],
      "heismanWinner": true, "heismanFinalist": true,
      "personality": "clutch", "discipline": 82,
      "stars": 3, "coachedByUser": true
    }
  ]
}
```

- `id` is the player's `exportId`, a uuid minted on first export and kept, so re-exporting the same league gives the same ids. In-game ids are short (decision 12) and never leave the college save.
- Export the top prospects by draft grade, sized to a BS Football draft (`store.ts` calls `generateDraftClass(224)` today; read it, don't hardcode it) plus about 40% extra as undrafted free agents.
- `collegeStats` uses BS Football's existing `CollegeStats` shape, filled from real simulated seasons. `heismanWinner` and `heismanFinalist` keep their field names for compatibility whatever the award is called on screen.

### 9.2 Import rules in BS Football

- **Which draft:** the file carries `draftYear`; `importDraftClass` already takes a `targetYear`. Default to the league's next draft and let the user change it.
- **Replace or merge:** today imports are appended. Add "replace this year's class". The real-roster league has real prospect classes baked into the roster file for upcoming drafts, so make the choice explicit.
- **Rank re-map (protects NFL balance):** sort by exported rank. For slot i, take the target OVR that `generateDraftClass` would give that slot, and scale the prospect's ratings so his OVR lands within about 4 points of it, preserving his rating profile. A star stays a star, and a juiced college league cannot ship fifteen 85-OVR rookies. Commissioners in God Mode can turn the re-map off.
- **Carry the story:** show real college stats, awards and "coached by you" on the scouting card and player page.

### 9.3 Account link

`draft_classes`: `id`, `user_id`, `league_id`, `league_name`, `season`, `draft_year`, `payload` (gzipped v1 file, a few hundred KB), `created_at`. Row-level security: owners read and write their own rows. One row per league and draft year, upserted. BS Football lists the signed-in user's classes at draft time. Do not couple the two games' saves beyond this table.

## 10. Budgets and calibration

Budgets (fail a test when exceeded):

| What | Budget |
|---|---|
| New league generation | under 5 s desktop |
| Sim one week (69 games, quick sim) plus autosave | under 2 s desktop, under 5 s on a mid-range phone |
| Rows rewritten by a week's autosave | stat rows for dressed players (about 6,800), the week's game rows and standings rows only. No player rows, no program rows |
| Local database after 20 seasons | under 60 MB |
| Cloud snapshot after 10 seasons, measured as the uploaded string `encodeSave` returns | under 5 MB; hard-fail test at 15 MB (the cap is 20 MB of that string, which is 15 MB of gzip) |

Spike baseline on a desktop M4 (phone not measured; the phone budget rests on an estimate of 2.4 to 3.6 s): generation 0.42 s including the first write, a week 0.6 s of which 0.05 s is the sim.

Calibration starting points. These are approximations from memory, not sourced figures: check them against a current stats source and record what you used in the balance PR.

- Scoring around 26-29 points per team per game across the league.
- Home field worth about 2-3 points.
- Favorites by about 7 points win roughly 70% of the time, by 14 roughly 85%, by 21 roughly 93-95%.
- A top-five roster beats a bottom-twenty roster by five touchdowns on average, and still loses to a mid-tier team a few times a decade.
- Where the untouched engine stands against these (spike, quick sim, league starting-22 OVR about 64): 23.8 points per team, no home edge, favorites by 7 / 14 / 21 win about 70 / 87 / 96%, top-five beats bottom-twenty by 25 and loses to a mid-tier team 8.7% of the time, 60-point games almost never happen. Win rate for a given spread is already right; scoring level, home field and top-end separation are not.
- Passing and rushing leaders, sack and interception rates within the range of recent real seasons, as BS Football's sim calibration PRs did for NFL stats.

## 11. Real-world facts as of December 2026

Encode these as data. Several changed in the last year and will change again.

- **Playoff:** the 2026 season uses a 12-team field. From the 2027 season the field is 24: five automatic bids (the ACC, Big 12, Big Ten and SEC champions and the highest-ranked Group of 6 team) and 19 at-large. Seeds 1-8 get a bye and then a home game; seeds 9-16 host seeds 17-24 on campus. Power-conference championship games are eliminated. The regular season is 12 games with two open weeks. The format runs through the 2031-32 season.
- **Portal:** a single January window (Jan. 2-16 in 2026); the spring window was eliminated.
- **Rosters:** 105-player limit under the House settlement, all of whom may be on scholarship.
- **Revenue sharing:** about $20.5M per school across the whole athletic department for 2025-26.
- **FBS size:** 136 programs in 2025; North Dakota State and Sacramento State moved up for 2026, making 138. Ten conferences and two independents. Known 2026 sizes: ACC 17, American 14, Big 12 16, Big Ten 18; take the rest from the ESPN list below.
- **Believed current, verify before coding:** overtime gives each team a possession from the 25, requires a two-point try after a touchdown from the second overtime, and becomes alternating two-point tries from the third; the clock stops on first downs only in the last two minutes of each half; there is a two-minute timeout.

Sources:

- https://abc7.com/post/cfp-24-team-format-what-need-know-new-playoff/20027109/
- https://www.ncaa.com/news/football/article/2026-11-11/everything-know-about-24-team-college-football-playoff-bracket
- https://www.espn.com/college-football/story/_/id/46524004/ncaa-adopts-jan-2-16-transfer-portal-window-fbs-fcs-26
- https://www.espn.com/college-football/story/_/id/49498819/college-football-conference-changes-realignment-fbs
- https://africa.espn.com/college-football/story/_/id/47086036/college-football-2025-2026-transfer-portal-preview-tampering-carousel-cap
- https://www.nbcsports.com/college-football/news/ncaa-cabinet-tweaks-college-football-calendar-with-14-week-season-and-bowl-rule-change

## 12. Out of scope for the beta

- Multiplayer or online dynasties.
- One shared save where the college and pro leagues advance together. The bridge is a file and a table.
- FCS, promotion and relegation, conference realignment during a save.
- A roster-update pipeline. Real names are allowed (decision 4), but a recurring real-roster refresh like BS Football's is not part of the beta unless Tyler picks a source (open question A).
- High school or youth layers.
- New 3D work. The chase-cam sim is reused as it stands; college-specific field art can come later.

## 13. Things to find out by reading the code, not by guessing

- The exact fields the sim reads from `Player` and `Team` (let `tsc` tell you once the parameter types are narrowed).
- Whether any component the college app wants (`BoxScore`, `PlayerModal`, `AnimatedField`, `GameFieldCanvas`) reaches into `useGameStore`. If it does, lift the data it needs into props in a small BS Football PR before reusing it.
- How `scripts/check-help-sheet.mjs` discovers sheets, so the new one is checked.
- Where Hoops keeps its tests, and follow that. Otherwise put college engine tests under `tests/college/`, which the root vitest config already includes.
- How BS Football decides Premium and the 3D quota (`SubscriptionProvider`, `sim3dQuota.ts`, `requirePremium.ts`) so the college app asks the same questions the same way.
