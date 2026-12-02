# BS College Football: Phase 0 spike results

Run 2026-12-01 on branch `spike/college-scale`, cut from `origin/main` at `586f4306` (PR #775). The spec was written against `81d78532`; nothing the spike depends on moved between the two.

**Recommendation: go, with changes.** The engine is fast enough at 138 x 85 by a wide margin and the per-table save design in section 6.2 is the right direction. Two things have to change before Phase 2 builds on them: the save sketch misses two of the five budgets as written (both fixable, numbers below), and the quick sim needs a `RuleSet` retune for college, though not a rating offset.

## How this was measured

- Harness: `scripts/college-spike/` (`core.ts`, `run-node.ts`, `run-browser.ts`). It imports the real `generatePlayer`, `recalculateOvr` and `simulateGame`. No file under `src/` was changed.
- `Math.random` is replaced by a seeded PRNG (mulberry32, seed 20261201). Two full runs produced identical numbers. Player ids come from a second seeded stream because `generatePlayer` uses `crypto.randomUUID()`.
- League: 138 programs x 85 players (QB 5, RB 6, WR 11, TE 5, OL 15, DL 12, LB 10, CB 10, S 7, K 2, P 2), four class years, 4 conferences of 17 and 5 of 14. Twelve games in twelve weeks: four non-conference weeks, eight conference weeks, random pairings, random home team.
- 20 seasons, 16,560 games. Turnover per offseason (averages): 2,638 graduate, 145 juniors declare early, 361 leave the sport, 851 transfer, 3,144 freshmen arrive. Players gain about 3.3 OVR a year.
- Machine: Mac mini, Apple M4, 10 cores. Node v25.8.2 for the sim and size numbers; headless Chrome 158 with a fresh profile for the IndexedDB numbers (Dexie, real disk).
- Raw output is in `docs/college/spike-data/`.
- The harness and the raw output live on the `spike/college-scale` branch only. They are throwaway and are not merged to `main`; this write-up is.

To rerun: `node scripts/college-spike/build.mjs` (Node), `node scripts/college-spike/build.mjs --browser --no-run && node scripts/college-spike/run-browser.mjs` (Chrome), `node scripts/college-spike/build.mjs --possessions=11` (what-if). It needs `node_modules`; in the worktree that is a symlink to the main checkout's.

### What was not measured

- **Phone timing.** Every timing is from the M4. Phone numbers below are estimates and are marked.
- **Play-by-play.** Only `simulateGame` ran. `simulatePlayByPlay` (the user's live game) was not timed or scored.
- **Injuries, bye weeks, postseason, real schedule rules.** The store handles injuries, not `simulateGame`, so every player was healthy.
- **BS Football's real-roster ratings.** The reference league is BS Football's own generated one.
- **Real college reference figures** (scoring, shutout and 60-point rates). The targets are the spec's section 10 starting points, which the spec says are from memory. Where I add a real-world figure it is also from memory and marked.
- **Recruiting.** The recruit and board tables are synthetic rows of the section 6.1 shape, used for size only.

## 1. Budgets (section 10)

| Budget | Measured | Result |
|---|---|---|
| New league generation under 5 s, desktop | 43 to 54 ms to generate 11,730 players and depth charts (Node and Chrome), plus 373 ms for the first IndexedDB write of programs and players. About 0.42 s total. Schedule and recruit generation were not included. | **Pass**, by about 10x |
| Sim one week (69 games) plus autosave under 2 s, desktop | Chrome, 240 weeks: 603 ms median, 650 ms p95, 725 ms worst. Sim is 46 ms of that; the IndexedDB write is 557 ms. Node, sim and stat merge only: 55 ms median, 0.76 ms per game. | **Pass** |
| Same, under 5 s on a mid-range phone | Not measured. **Estimate: 2.4 to 3.6 s**, assuming a phone is 4 to 6 times slower than the M4 at both JavaScript and IndexedDB. | Pass on the estimate, with little room |
| A week's autosave rewrites stat rows and game rows only | 11,730 stat rows, 69 game lines, 1 full box score (24 in the last week), 138 program rows. 2.5 to 2.7 MB of JSON. No player rows. | **Pass by the letter, fail by intent.** Every stat row of the season is rewritten every week, because the sim touches every player it is handed (see section 4). The 138 program rows are rewritten too because `record` sits on `Program`; they are 676 KB, mostly depth charts. |
| Local database after 20 seasons under 60 MB | Chrome reports 85.5 MB used (the IndexedDB folder is 89 MB on disk). The same rows are 48.1 MB as JSON. Season 1: 19.6 MB, season 5: 45.1 MB, season 10: 55.0 MB. | **Fail** as sketched |
| Cloud snapshot after 10 seasons under 5 MB compressed; hard fail at 15 MB | 6.89 MB gzip, which uploads as 9.19 MB because `encodeSave` base64-encodes it. | **Fails the 5 MB budget**, passes the hard limit |

Both failures come from the same two causes, and both were measured with them removed:

| Slim snapshot, 10 seasons | JSON | gzip | Uploaded size |
|---|---|---|---|
| As sketched in 6.1 and 6.2 (uuid ids, all box scores and game lines kept) | 29.4 MB | 6.89 MB | 9.19 MB |
| Short league-local ids instead of 36-character uuids | 19.6 MB | 2.44 MB | 3.25 MB |
| Short ids, full box scores for the current season only | 16.7 MB | 2.08 MB | 2.77 MB |
| Short ids, current-season box scores, game lines for 3 seasons | 15.6 MB | 1.87 MB | 2.49 MB |

At 20 seasons the same four rows are 48.1, 31.2, 25.0 and 22.2 MB of JSON (11.84, 3.96, 3.18 and 2.67 MB gzip). Chrome stored about 1.8 bytes on disk per byte of JSON in this run, so the last row would be **about 40 MB on disk (estimated**, not run in Chrome), under the 60 MB budget.

Uuids are random hex and do not compress. Each compact game line carries nine of them (game, two teams, six top performers), which is why game lines are the largest part of the season-10 gzip.

## 2. Scoring

All 20 seasons and the first 10 agree to within 0.1 points; the table uses seasons 1 to 10 (8,280 games). League starting-22 OVR averaged 63 to 64 throughout. "Rating gap" is the difference in starting-22 mean OVR (best QB, RB, 3 WR, TE, 5 OL, 4 DL, 3 LB, 2 CB, 2 S).

| | Measured | Spec target |
|---|---|---|
| Points per team per game | **23.8** | 26 to 29 |
| Average margin | 12.1 | |
| Shutouts | 0.32% of team-games (0.64% of games) | none given; real college is several times that (from memory) |
| 60-point games | 1 team-game in 16,560 (0.006%). 50 or more: 0.09% | none given; real college has 60-point games most weeks (from memory) |
| Home team | wins 49.0%, average margin -0.1 points | home field worth 2 to 3 points |
| Ties | 0.48% of games | college has none |
| Margin per point of rating gap | 1.65 points | |

| Rating gap | Games | Favorite wins | Upset | Tie | Avg margin | Avg score | Within 7 |
|---|---|---|---|---|---|---|---|
| 0 to 1 | 1,508 | 48.5% | 50.9% | 0.6% | 0.0 | 23.7 - 23.7 | 45.0% |
| 1 to 2 | 1,262 | 59.8% | 39.8% | 0.4% | 3.0 | 25.2 - 22.2 | 42.1% |
| 2 to 4 | 2,255 | 66.6% | 33.1% | 0.3% | 5.2 | 26.5 - 21.2 | 40.8% |
| 4 to 6 | 1,516 | 74.7% | 24.5% | 0.8% | 8.6 | 28.4 - 19.9 | 37.3% |
| 6 to 8 | 802 | 82.4% | 16.8% | 0.7% | 12.2 | 30.1 - 17.9 | 29.7% |
| 8 to 11 | 657 | 88.6% | 11.4% | 0.0% | 14.6 | 31.1 - 16.5 | 23.6% |
| 11 to 15 | 245 | 93.9% | 5.7% | 0.4% | 19.1 | 32.8 - 13.7 | 15.5% |
| 15 and up | 35 | 97.1% | 2.9% | 0.0% | 21.9 | 34.2 - 12.2 | 8.6% |

Score distribution by team-game: 0-9 points 7.2%, 10-19 27.3%, 20-29 35.9%, 30-39 23.9%, 40-49 5.7%, 50-59 0.08%, 60+ 0.006%.

Against the calibration points in section 10:

- **Win rate for a given spread is right.** Reading across the table, a 7-point favorite wins about 70%, a 14-point favorite about 87%, a 21-point favorite about 96%. Targets were 70, 85 and 93 to 95.
- **The top of the league does not separate enough.** Top-5 rosters against bottom-20 rosters (1,000 games, gap 19 OVR): average margin 25.0, top team wins 98.4%. The target is about five touchdowns. Top-5 against the middle 20 (gap 12): margin 17.0, and the top team loses 8.7% of the time, which is most of a loss per season rather than a few per decade.
- **There is no blowout tail.** The best teams average 34 and almost nobody reaches 50.

### Does the sim give believable college scores from lower ratings?

**Not as it is. It needs a retune in `RuleSet`, and it does not need a rating offset.**

Absolute rating level moves scoring a lot. Mirror matchups between teams built at one level, 1,500 games each:

| Starting-22 OVR | 46 | 54 | 62 | 70 | 77 | 82 |
|---|---|---|---|---|---|---|
| Points per team | 13.0 | 18.7 | 22.2 | 27.8 | 30.3 | 30.9 |
| Shutouts (team-games) | 3.4% | 0.8% | 0.2% | 0.03% | 0 | 0 |

So two bottom-ten programs play a 19-19 game and two top-ten programs play a 28-28 game. That direction is fine, but the league average lands at 23.8.

For reference, BS Football's own generated league (53-man rosters from `generateRoster`, tier mean 55 to 75) through the same harness: starting-22 OVR 60.1, 21.8 points per team, 1.48 points of margin per OVR point, home edge +0.3, ties 0.5%. The college league is rated slightly higher than that league, so "lower ratings" is not what holds college scoring down. The fixed nine possessions per team is.

Two what-ifs, same league and schedule seed for each row. The possessions rows change the constant in the bundled copy of the engine only; `src/` is untouched.

| What-if | Points per team | Margin per OVR point | Top-5 vs bottom-20 margin | Top-5 loses to mid-20 | 60+ team-games |
|---|---|---|---|---|---|
| 9 possessions (today) | 24.0 | 1.57 | 26.2 | 4.1% | 0 |
| 10 possessions | 26.4 | 1.70 | 28.2 | 3.7% | 0 |
| **11 possessions** | **28.8** | 1.80 | 29.3 | 2.5% | 0.02% |
| 12 possessions | 30.9 | 1.85 | 30.5 | 2.6% | 0.12% |

| What-if | Points per team | Margin per OVR point |
|---|---|---|
| No offset | 23.8 | 1.68 |
| +4 to every rating the sim sees | 25.1 | 1.60 |
| +8 | 26.4 | 1.53 |
| +12 | 27.6 | 1.42 |

A rating offset raises scoring but flattens the gap between good and bad teams, which is the opposite of what college needs. More possessions raises scoring and widens margins together. (Each what-if table uses its own draw of the league from the same generator, so compare rows within a table and not across tables.)

What `RuleSet` needs for the quick sim, in order of effect:

1. **Possessions per team** as a parameter, around 11 for college. It is a local constant today (`src/lib/engine/simulate.ts:954`).
2. **A home-field term.** `simulateGame` has none.
3. **No ties**, and a real overtime rule for the quick sim.
4. **Something for the blowout tail.** Even at 12 possessions the top-5 against bottom-20 margin is 30, not 35, and 60-point games stay rare. The fourth-quarter rule that benches every 70+ OVR player once a team leads by 21 (`simulate.ts:1112-1128`) is a likely contributor; I did not isolate it.

## 3. Save sizes

Snapshots are taken at the end of the regular season, so the current season's stats and games are included.

**Full BS Football `Player` shape, BS Football retention rules** (retired players stay in `players[]` with their season logs, as `store.ts:9770` does; the current season's schedule with full `GameResult`s). This is a lower bound: it leaves out the rest of `LeagueState`.

| Season | Players in save | JSON | gzip | Uploaded size |
|---|---|---|---|---|
| 1 | 11,730 | 35.6 MB | 5.64 MB | 7.53 MB |
| 5 | 24,294 | 104.1 MB | 8.75 MB | 11.67 MB |
| 10 | 39,913 | 183.5 MB | 12.45 MB | 16.60 MB |

Serializing that whole league, which BS Football does on every autosave, took 72 ms at season 1 and 345 ms at season 10 before any write. If retired players were dropped entirely the full shape would level off near 52 MB JSON, 6.2 MB gzip.

**Slim shape from sections 6.1 and 6.2** (slim `CollegePlayer`, sparse `playerSeasonStats` rows, compact game lines for every game, full box scores for the user's 12 games and 23 postseason-sized games a season, departed players reduced to a one-line summary unless drafted or decorated).

| Season | JSON | gzip | Uploaded size | Chrome IndexedDB |
|---|---|---|---|---|
| 1 | 10.2 MB | 1.95 MB | 2.60 MB | 19.6 MB |
| 5 | 20.0 MB | 4.41 MB | 5.88 MB | 45.1 MB |
| 10 | 29.4 MB | 6.89 MB | 9.19 MB | 55.0 MB |
| 20 | 48.1 MB | 11.84 MB | 15.78 MB | 85.5 MB |

Where the season-10 slim snapshot goes (gzip): game lines 1.52 MB, full box scores 1.40, stat rows 1.35, active players 1.01, departed summaries 0.98, departed kept in full 0.32, programs 0.30.

Other measured sizes:

- If the stat rows of summarized players are kept instead of deleted: 42.4 MB JSON and 9.55 MB gzip at season 10, 78.1 and 18.0 at season 20. The pruning rule in 6.2 is doing real work.
- In season, the recruiting tables (3,200 recruits with 12 suitors each, 138 boards of 35) add 5.3 MB JSON, 0.75 MB gzip.
- One full `GameResult` is about 15 KB. A full active `Player` averages 1.9 KB in season 1 and 3.3 KB once the league has four classes of history; the slim one is 0.57 KB.

The slim shape is 6 times smaller than the full one at season 10 in JSON, but less than 2 times smaller in gzip, because the full shape is mostly repeated stat keys that compress away. The case for 6.2 is the local write (2.6 MB of rows a week instead of a 36 to 184 MB blob), not the cloud size.

## 4. Where the code and the spec disagree

1. **No home-field advantage in the quick sim.** Section 10 calibrates to home field being worth 2 to 3 points. `simulateGame` accepts `homeCoachBonus` and `awayCoachBonus` and never reads them (`src/lib/engine/simulate.ts:934-935` are the only mentions inside the function), and has no home term. The only home tilt is a 55/45 coin flip in overtime (`simulate.ts:1200`). Home edge exists only in `getMatchupWinProbability` and `generateBettingLine` (`simulate.ts:148-180`), so betting lines assume an edge the sim does not apply.
2. **Quick-sim games can end tied.** `simulate.ts:1185-1196` leaves 15% of regulation ties as ties when `week <= 18`. Section 5 puts overtime logic in `playByPlay.ts`; the quick sim has its own, and it is a coin flip.
3. **"A week of games rewrites small stat rows" (6.1) is all 11,730 of them.** `simulateGame` stamps `gamesPlayed` on every available player it is given (`simulate.ts:1370-1375`) and gives every offensive lineman on the roster a snap and a pass block on every play (`simulate.ts:1245-1249`, `1361-1368`), all 15 of them here. Passing a 49-man two-deep instead cuts the rows to 6,762, cuts sim time from 0.74 to 0.48 ms a game, and leaves scoring where it was (24.0 against 23.8 points, same margins).
4. **Line play is averaged over every lineman passed in.** `olPower` and `dlPower` (`simulate.ts:342-349`) average all OL and all DL, not the starters, so an 85-man roster dilutes its own line with third-stringers. Section 4 says to narrow the sim's types to a `SimTeam`; it should also say the college app passes the dressed roster and never the 85.
5. **The cloud cap is on the base64 string.** `MAX_CLOUD_PAYLOAD_CHARS` (`packages/core/src/supabase/cloudSaves.ts:45`, checked at `:69`) limits the uploaded payload, and `encodeSave` (`:133`) base64-encodes the gzip, which adds a third. A 15 MB gzip is a 20.0 MB payload. Section 10's "hard-fail at 15 MB (the cap is 20 MB)" has no headroom if it means gzip bytes; it should be stated as uploaded size.
6. **`Math.random` stubbing does not make ids reproducible.** Section 2 calls for seeded snapshot tests. `generatePlayer` takes ids from `crypto.randomUUID()` (`src/lib/engine/playerGen.ts:1-3`), so a Phase 1 snapshot that includes ids has to pin them some other way.
7. **The cited seeded-PRNG pattern is not a `Math.random` stub.** `tests/unit/mockDraftData.test.ts` builds a seeded function and passes it to `chooseDraftPick` as `rng`; it never replaces `Math.random`.
8. **Name generation holds module state and the pool is too small.** `randomName` (`src/lib/data/names.ts:63-84`) keeps a module-level set of used names, with 220 first names and 199 last names: 43,780 combinations. A college league has 11,730 players at creation and adds about 3,150 a year, so the pool is exhausted around season 11 and every later name is a ten-try miss followed by a duplicate. The same set means the random sequence depends on how many players the process has already generated, which matters for the seeded tests in Phase 1.
9. **`possessions` is a hardcoded local** (`simulate.ts:954`), as is the 21-point bench rule. Section 5 says to retune through `RuleSet`; both need to be lifted into it first.
10. **The spec's baseline commit is stale by a few PRs** (`81d78532` against `586f4306`). The line counts and symbols I checked still match: `store.ts` 12,200 lines, `leagueStore.ts` 2,042, the 14-line `packages/sport-football` stub, 231 test files, `generateDraftClass(224)`.

## 5. Recommendation

**Go, with these changes to the spec before Phase 2 starts.**

Performance is not the risk the spec feared. A week of 69 games sims in about 50 ms, and a league generates in about 50 ms. The 85-man roster (decision 6) costs nothing that matters.

Changes to section 6:

1. **Ids are short and league-local** (an integer or a few base-36 characters) for players, programs and games. Mint a uuid only in the draft-class export, where section 9 needs a stable one. This alone brings the 10-season cloud snapshot from 6.9 MB to 2.4 MB gzip.
2. **Bound game history.** Keep full box scores for the current season and compact lines for a few seasons, or keep them locally and leave old ones out of the cloud snapshot.
3. **Pass the dressed roster to the sim**, about 49 players. It fixes the diluted line play, halves the weekly stat-row write and makes the sim a third faster.
4. **Move `record` off `Program`** into a standings table, so a week does not rewrite 138 depth charts.
5. **State the cloud budget as uploaded size**, and keep the season-10 size-guard test from 6.2.

Changes to Phase 1 item 5 (`RuleSet`):

6. Add possessions per team, a home-field term, a no-ties flag with an overtime rule for the quick sim, and the blowout-rest rule. Drop the rating offset from the candidate list: it flattens the league.
7. Plan a short balance pass on top-end separation after those are in. Possessions alone gets scoring to 28.8 but leaves the top-5 against bottom-20 margin at 29, not 35.

One for BS Football regardless of this project: finding 1 means betting lines price in a home edge the quick sim does not have.

Still open after this spike: timing on a real phone (the 5 s phone budget passes only on an estimate), and scoring from `simulatePlayByPlay`, which the user's own games will use.
