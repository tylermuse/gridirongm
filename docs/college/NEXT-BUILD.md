# BS College Football: what to build next

Written 2026-12-29 for Claude Code, against `main` at `a668ff1`. This is the working brief for everything that is left. `BUILD-SPEC.md` (same folder) is the original spec and is still the reference for the data model, budgets and design goals. **Where the two differ, this file wins**, because it was checked against today's code and rules. Where either differs from the code, trust the code and say so in your PR.

## Start here (paste this to Claude Code)

> Read `CLAUDE.md`, `docs/college/NEXT-BUILD.md` and `docs/college/BUILD-SPEC.md`. Build the college football game in the order in NEXT-BUILD section 4, one PR per step, starting with step 8a. Work in a git worktree, not my checkout. Don't merge; I merge. If an earlier PR isn't merged yet, stack the next one on it. Keep going from step to step without asking me, and stop only at the four gates. Use the defaults in section 3 for anything undecided and list what you assumed in the PR.

## 1. Where things stand

Steps 1 to 7 of the spec are done. Nothing under `apps/bs-college-football` has changed since 2026-12-02.

| Works today | Where |
|---|---|
| Shared engine: quick sim, play-by-play, Live Coach, 3D bridge | `packages/sport-football/src/{sim,players,sim3d,components}` |
| College scoring rules for the quick sim | `sim/ruleSet.ts` (`COLLEGE_RULES`) |
| 138 programs, 15,481 real players, cut to 85 a team, ratings generated from prestige, stars, class year and real production (`scripts/college/add-production.mjs`) | `src/lib/data/{programs,roster}.json`, `src/lib/league/createLeague.ts` |
| Database, snapshot format, cloud push and pull (nothing calls the cloud part) | `src/lib/league/{db,snapshot,cloud}.ts` |
| Program picker, login, roster page, feedback and help sheet | `src/app`, `src/components` |
| Vercel project `bs-college-football`, deploying from `main` | Private behind Vercel login, `noindex`, no custom domain |

Not started: games, schedule, standings, rankings, playoff, rollover, draft export, recruiting, portal, NIL, coaches, live games, shows, marketing.

There is no store, no navigation and no `/league` sub-page. `/league` is one read-only roster page.

## 2. What changed since the spec, and traps found in the code

Read this before writing anything. Each item breaks something the spec assumes.

1. **Redshirts are gone.** In June 2026 the NCAA replaced "four seasons in five years" with **five seasons in five years**, counted from high school graduation or the 19th birthday. The four-game redshirt rule went with it. Players finishing their fourth season in fall 2026 can return for a fifth in 2027. So: delete the redshirt idea everywhere (section 8.1 of the spec, `redshirted` on `CollegePlayer`), and give everyone five seasons. See section 5.1.
2. **The first class of seniors is a bulge.** The real roster's class years are estimates, and one seed gives 3,924 seniors out of 11,730 (33%). If they all left at once, the talent band and roster counts would swing. The fifth year absorbs much of it; test it.
3. **Raw college ratings cannot go to BS Football.** Measured on a new league, juniors and seniors ranked by OVR: #1 is 85, #32 is 78, #100 is 75, **#224 is 73**. BS Football's own class, averaged over 40 generated ones and sorted by OVR, is 76, 63, 52 and **27** at those same four spots. The rank re-map (step 12) is not optional polish. Without it, one import ruins a pro league.
4. **BS Football's importer already has Replace.** `importDraftClass(prospects, targetYear, mode)` takes `'add' | 'replace'` and blocks Replace once the draft has a pick in it. The spec asks you to build that; don't. What it lacks: it accepts only a bare JSON array, ignores rank, stats, awards, height, weight and sub-position, invents a scouting label, and re-ranks by OVR. There are **two** import screens in `src/app/draft/page.tsx` (one near line 822, one near line 1020). Both need the new format.
5. **`saveLeague` and `saveChanges` only add or overwrite rows.** Nothing deletes a player who graduated or a recruit who signed. Add deletes to `LeaguePatch` in step 8a or departed players come back on reload.
6. **`LeagueState`, `loadLeague` and the cloud snapshot cover five tables only.** `games`, `boxScores`, `recruits`, `boards` and `history` are declared in Dexie but never read, written or snapshotted. Every step that starts using one must add it to load, save, snapshot **and** the round-trip test in the same PR.
7. **Live games can end tied and play NFL overtime.** `playByPlay.ts` and `liveCoachEngine.ts` ignore `RuleSet`: overtime is sudden death, regular-season ties stand, and there is no home edge. The quick sim has none of these problems.
8. **The live game page cannot be reused.** `src/app/game/[id]/page.tsx` is 4,106 lines and tied to BS Football's store, as is `PlayerModal.tsx`. These are free of the store and can be shared: `BoxScore`, `AnimatedField`, `GameFieldCanvas`, `PlayCallMenu`. `LiveSim3D` is already in the package.
9. **Elite teams lose too often.** Today, top-5 programs beat bottom-20 programs by 27 (target about 35) and lose 11% of games to mid-table teams (target: a few a decade). No `RuleSet` value fixes it. See step 10c.
10. **The ACC has 17 teams.** An odd number of teams cannot all play nine conference games. The real league has one team play eight. The MAC has 13. Any scheduler that assumes even conferences will fail on these two.
11. **The shared generators call `Math.random`.** Wrap every call into `@bs/sport-football` in `withRandom(rng, ...)` from `lib/league/random.ts`. It only covers synchronous code.
12. **Help sheets have a size limit** (24,000 characters, held by `tests/feedback-answer.test.ts` for BS Football). BS Football's sheet is nearly full, so step 12 has to trim a line to add one.

## 3. Decisions

**Settled by Tyler:** separate app; real school, conference and player names as plain text; 85-man rosters; no logos, mascots, wordmarks or photos; the roster data has no download button.

**Defaults to use until Tyler says otherwise.** Keep each in a data file or `config.ts` so changing it is one edit.

| Question | Default |
|---|---|
| Bowl, trophy and award names | Generic: "Player of the Year", "Quarterfinal", "Bowl game". No real bowl or trophy names |
| Coaches | Real head coaches at every program, and real coordinators and position coaches where known (Tyler, 2026-12-30), from `lib/data/coaches.json`, built by `scripts/college/build-college-coaches.mjs`. Ratings, later hires and anyone not in the file are generated |
| Product name, domain | "BS College Football", no domain |
| Premium | One subscription across all games, read-only here; no new paid gates |
| Playoff format | 12 teams in the 2026 season, 24 from 2027, as in real life. A league setting can force either |
| Real roster updates | None. The 2026 roster is frozen |
| Difficulty | One level |

**Gates. Stop, write up the numbers, and wait for Tyler:**

- **Gate A**, after step 10c: is a 20-season league healthy?
- **Gate B**, step 13: before any Supabase migration is applied. Tyler applies it.
- **Gate C**, after step 16: Tyler plays recruiting for a season before the portal is built on top of it.
- **Gate D**, before anything touching Stripe, a public domain, or removing `noindex`.

## 4. Build order

Numbers match `BUILD-SPEC.md` section 7. Two changes from the spec: step 8 is split up, and the live game (step 20) moves ahead of recruiting, because watching your own team in 3D is a large part of what brings players to BS Football.

### Stage 1: a season you can play

**8a. Store, saving and navigation.**
- `src/lib/store/leagueStore.ts` (Zustand). Thin: it calls pure functions in `lib/league` and saves the rows they changed. Keep indexes in memory: `playersById`, `rosterByProgram`, `programsById`, `gamesByWeek`. Never scan 11,700 players in a render.
- Engine functions return a patch: `{ meta?, programs?, players?, standings?, playerSeasonStats?, games?, boxScores?, deletePlayers?, ... }`. The store applies it to memory and passes the same patch to `saveChanges`. One transaction per action.
- Randomness: derive a stream per action with `rngFor(seed, season, week, tag)`, hashed from those four values. No stream state is saved, and any bug can be replayed.
- Move the roster page into a shell with a sidebar (a drawer on phones). Use one "Sign Up Free" button for signed-out players, and put account and league controls at the top of the phone menu. Both match what BS Football does now.
- "Your leagues" on the home page: list, open, delete with a confirm.
- Raise `SCHEMA_VERSION` to 2, drop `redshirted`, and write the migration.
- *Done when:* a league survives reload; deleted rows stay deleted; a version 1 save opens.

**8b. Schedule.** Pure `buildSchedule(programs, season, rng)`. Rules in section 5.2. Rivalries go in `src/lib/data/rivalries.json` as pairs of program ids.
- *Done when:* a test builds 200 seeded seasons with zero violations, including the ACC and MAC cases.

**8c. Play a week.** `dressedRoster(program, players)` in one helper: 49 players with the counts in `tests/college/_league.ts` (`DRESSED`), healthy players first, in depth-chart order. Every sim call uses it. `simWeek(state, rng)` plays all games with `COLLEGE_RULES`, updates standings and season stats, rolls injuries, and moves the week on. "Sim week" and "Sim to end of season" buttons.
- Injuries: the quick sim does not create them. Use BS Football's weekly injury roll in the store as the pattern, simplified to a type and weeks out.
- *Done when:* a week writes only stat, game, standings and meta rows, plus the few players hurt or healed; it finishes inside the budget; the league averages 26 to 29 points a team.

**8d. Season pages.** Dashboard (next game, record, last result, one clear next action), schedule, standings by conference, any team's page, player page, box score, depth chart with drag or tap to reorder and an auto-sort button.
- Player page is new and small. Do not port `PlayerModal`.
- *Done when:* every page works at 375 px wide without sideways page scroll.

**9. Rankings, playoff, awards.**
- Weekly Top 25 and the committee ranking: section 5.3. Playoff formats: section 5.4.
- Conference title games where the format says so. Bowl games for teams with six wins left out of the bracket, paired by rank.
- Awards: Player of the Year with four finalists, best player per position group, All-America first and second team, conference player of the year. Start from the scoring in `src/lib/engine/awards.ts`.
- Pages: Top 25, bracket, awards.
- *Done when:* 200 seeded postseasons each produce one champion with no ties, no team in two games in a round, and correct automatic bids.

**10a. Next season.** Order: awards → departures → development → incoming class → depth charts → new schedule. Split `LeaguePhase` so each offseason step is its own phase and a reload mid-offseason resumes in place.
- Departures and development: section 5.1. Until recruiting exists, `placeholderClass()` gives each program freshmen to fill its position quotas at its talent level. Recruiting replaces that one function.
- Prestige moves toward results by at most 3 points a year.
- `history`: one row a season with champion, final Top 25, awards, and each program's record.
- Trim old data as spec section 6.2 says.
- *Done when:* the soak test passes (section 6).

**10b. Cloud saves.** Connect `cloud.ts`: signed-in leagues sync after each week and on opening another device. Copy the conflict rule from `apps/bs-basketball/src/lib/persistence/cloud.ts`. Add the 10-season size test.

**10c. Balance: make the best teams better.** The gap between good and bad teams has to count for more in the quick sim. Add it as a new `RuleSet` value (for example a multiplier on the rating gap) that is `1` for the NFL set, so BS Football does not change and `tests/unit/simSnapshot.test.ts` still passes. Target: top-5 over bottom-20 by 32 to 38, top-5 losing 3 to 5% to mid-table, with win rate by spread and scoring staying inside today's test bands.

**→ Gate A.** Report: talent band by season, points per team, champion variety over 20 seasons, best and worst records, save sizes, week timing.

### Stage 2: the link to BS Football, and live games

**11. Export a draft class.** After departures, "Export draft class" downloads a `bs-draft-class` v1 file (format in spec section 9.1). `draftYear` is the season plus one. Export the top 314 by draft grade: 224 draft slots plus 40% undrafted. Mint `exportId` once and keep it. Draft grade: section 5.1.
- Show it as a page, not only a download: your players leaving for the pros, with grade, stars as a recruit and career stats.

**12. Import in BS Football.** Touches a live, paid game: spec section 2 rules apply in full.
- One parser, `src/lib/engine/draftClassFile.ts`, used by both import screens. It takes a v1 file or today's bare array. Old files must behave exactly as they do now.
- Re-map by rank: for rank *i*, the target OVR comes from the average of several `generateDraftClass(224)` runs at that slot (`store.ts` near line 1121 already samples one). Scale ratings so OVR lands within 4 of the target, keep the shape of the ratings, and scale potential by the same change. Past 224, hold the last slot's target. The importer clamps `overall` to 40 but not the ratings it is given, so send full ratings and let it recalculate OVR.
- Keep the exported rank for `projectedRank`. Carry college, real stats, awards, height, weight, sub-position, personality and discipline.
- Show "You coached him" on the prospect and player page.
- Default to Replace for a v1 file, with Add one tap away. God Mode can turn the re-map off.
- *Done when:* a test exports from a seeded college league, imports into a BS Football league, and the class average at slots 1, 32, 100 and 224 is within 4 OVR of a generated class; and an old-format file gives the same players as before the change.

**13. Account link.** Table `draft_classes` as in spec section 9.3 with row-level security. The college game saves the class when a signed-in player exports. BS Football lists it at draft time. **→ Gate B.** The file path keeps working signed out.

**20a. College rules in the live engines.** Thread `RuleSet` through `playByPlay.ts` and `liveCoachEngine.ts` with NFL values that leave the seeded snapshots byte-identical.
- Overtime: first and second period from the opponent's 25, each team gets the ball; a touchdown in the second must be followed by a two-point try; from the third on, one two-point play each from the 3. One timeout each in the first and second, then one for the rest.
- Clock stops on a first down only in the last two minutes of each half. No ties. A home edge matching the quick sim.
- Check play-by-play scoring over 500 games. It has never been measured for college.

**20b. The live game page.** New and small: play-by-play, field, score, box score, Live Coach, and the 3D sim. Build it from the store-free components. If one still needs lifting out of `src/`, do that as its own PR in BS Football. Target under 1,000 lines, split into components.
- 3D follows BS Football's rules: Premium unlimited, free players on the same weekly allowance. Move `sim3dQuota.ts` to `packages/core` with a storage prefix instead of copying it, and leave BS Football's keys alone.
- Don't change the 3D camera or motion.
- *Done when:* a full game plays to the end in 2D and in 3D, including overtime, and its stats match what the season records.

### Stage 3: recruiting, portal, money

This is where the game will be judged. Read spec section 8.2 first. Starting numbers are in section 5.5.

**14. Recruits.** Generate each year's class at the start of the season: hidden ratings and potential, public stars and national rank with noise, home state, six hidden priorities. A bigger name pool: at least 1,500 first and 5,000 last names, tracked per league.

**15. The weekly loop.** Board of up to 35, weekly points, and six actions: scout, contact, offer, visit, pitch, NIL offer. CPU programs play by the same rules with a cheap heuristic. "Auto-recruit this week" must play sensibly.
- The screen answers three questions fast: who needs me this week, where do I stand with him, and what did my last action do. Show the reason for every interest change ("Visit: +9, you beat Iowa").
- *Done when:* CPU recruiting for all programs adds under 300 ms a week on desktop, and the design-target test below passes.

**16. Signing day.** Commits stay soft until signing day. Flips, late decisions, class rankings, and a signing-day page worth watching. Replaces `placeholderClass()`. **→ Gate C.**
- Test over 20 auto-played seasons and several seeds: a top-10 program signs a top-15 class in at least 70% of years; at least two programs that start outside the top 60 reach the Top 25; at least five different champions.
- Built (step 16 PR). Measured on seeds 2026, 77 and 4242: top-10 programs signed a top-15 class in 73%, 71% and 75% of years; 11, 12 and 14 programs from outside the top 60 reached the Top 25; 6, 12 and 11 different champions. Class score weights a class's best signees most (a bell curve, 9 signees wide then, 7 since step 17), which is what made the first target reachable. Not met: the spec's five-star target. 12 to 17% of five-stars reach 80 overall within three seasons, against "a bit more than half" becoming stars.

**17. Transfer portal.** Ten in-game days after the season. Entry comes from playing time against expectations, mood, and coaching changes. Ratings are visible. Enforce 85 at the end.
- Built (step 17 PR), between departures and development. Entry is from playing time and mood; coaching changes wait for step 19 and NIL for step 18. About 5 to 6% of rostered players enter and about 86% of them find a new school. A program's roster plus its recruiting commitments never passes 85 through the portal. The coach cannot cut a player or talk one out of leaving.

**18. NIL.** One yearly budget split between keeping players, the portal and recruits. No multi-year deals. Section 5.5.
- Built (step 18 PR). Budget `1,000 + 17,000 × q²`. Default split 40/20/40 (keeping players, portal, recruits); the coach sets it before week 1. Asks are `2 × (OVR − 62)²` in $K from 66 OVR up, and a transfer costs 1.5 times that. CPU programs use the default split and pay best first.

**19. Coaches.** Generated head coach, coordinators and position coaches with effects on development and recruiting. CPU firings and hires. Job offers for the player, who can take over a new program in the same league. The player can be fired after three seasons well under expectations.
- Built (step 19 PR). Staff lives on each program row (head coach, two coordinators, seven position coaches); the player's program has no head coach. The carousel runs with departures, so the offseason still has five steps. Expectations are wins out of 12 from prestige; a season 2.5 short is a bad one and three in a row gets a head coach fired, the player included. Real-roster leagues treat 35% of listed seniors as already in a fifth year in the first winter (`REAL_SENIORS_ALREADY_FIFTH`), which removed the season-two talent bump.

### Stage 4: launch

**21. News and shows.** Weekly headlines and recaps from templates first. The audio show only after that works, with the same Premium limits.
- Built (step 21 PR): the templated headlines and recaps only, as a view worked out from the save (`lib/league/news.ts`), with nothing stored. The audio show's first step is built separately (`lib/show`, `components/show/TeamSpotlight.tsx`, `/api/spotlight-show`): a voiced weekly episode with Marcus Cole and Tony Blaze, Premium only, 15 new episodes a month shared with the other games. It needs `ELEVENLABS_API_KEY` and a writer key (`OPENAI_API_KEY`) on the Vercel project and answers 503 without them. Not built: stat graphics, 3D replays, themed episodes, call-ins, episode packs.

**22. Public pages.** Home page with an animated hero, program pages for search, blog, sitemap, sign-up tracking. Tracking needs `'bs-college'` added to `AttributionApp` in `packages/core/src/analytics/attribution.ts`, which feeds Stripe data. **→ Gate D.**
- Built (step 22 PR): the hero, `/programs` and 138 program pages, a two-post blog and the sitemap. Not built, because each is behind Gate D: sign-up tracking (`AttributionApp`), opening the site to search (`robots.ts` and the layout's `noindex` both still shut it), and a public domain.

**23. Balance with Discord testers.** Then open to everyone.

## 5. Rules and starting numbers

Everything marked (tune) is a game-design starting point, not a researched figure. Keep them in `src/lib/league/tuning.ts`.

### 5.1 Eligibility, departures, development

- `ELIGIBILITY_SEASONS = 5`. `ClassYear` becomes `'FR' | 'SO' | 'JR' | 'SR' | 'GR'`, with GR shown as "5th year". `seasonsPlayed` counts seasons used. No redshirts, no waivers.
- **Draft grade** (0 to 100): OVR 60%, potential 25%, season production for his position 15%. Kickers and punters are capped low.
- **Who leaves:** every GR. JR, SR and GR players with a grade inside the top 224 leave for the draft with a chance that rises with the grade: near-certain in the top 32, about even near 150 (tune). Of the remaining SRs, about 45% use a fifth year (tune). A few players a team leave the sport.
- **Development:** average gain about 4 OVR from FR to SO, 3 to JR, 3 to SR, 1 to GR, which matches the class gaps `createLeague` starts with (-7, -3, 0, +3). Spread it widely: about 10% jump 8 or more, about 15% stall (tune). Growth slows near potential.
- **The check that matters:** league starting-22 OVR stays between 62.5 and 65.5, and the top ten between 71 and 76, in every one of 20 seasons. Today they start at 64.0 and 73.3.

### 5.2 Schedule

- 12 games in 14 weeks, two open weeks each, at most one game a week. No one plays the same team twice in the regular season. Six home games, or seven, or five at the least.
- Conference games per team. The four power leagues are the real 2026-27 numbers; the rest are defaults to check:

| Conference | Teams | Conference games |
|---|---|---|
| Big Ten, SEC, Big 12 | 18, 16, 16 | 9 |
| ACC | 17 | 9, except one rotating team plays 8 (in 2026 five teams really play 8; use one) |
| American, Sun Belt, Mountain West, Conference USA | 14, 14, 10, 10 | 8 |
| Mid-American | 13 | 8 |
| Pac-12 | 8 | 7 (everyone once) |
| Independents | 2 | 0 |

- That gives 828 games, 255 of them non-conference if the totals above hold. Power teams play at least one other power team out of conference. Non-conference games go mostly in weeks 1 to 4; independents play all year. No FCS opponents.
- Rivalry games go in the last two weeks where both teams can. Same-conference rivals play every year. Rotate the rest so everyone meets within four years where the size allows.
- Build conference games first, then match non-conference slots, then place weeks. Retry with a new sub-seed on a dead end, and fail loudly after 50 tries.

### 5.3 Rankings

- Power rating: least-squares on results with each margin capped at 24 and 2.5 points for home field, solved by simple iteration. Blend with a preseason rating (starting-22 OVR and last season's finish) that fades from 100% in week 0 to 0% by week 9.
- Poll score for the Top 25: power rating plus win percentage, with a drop for a loss that depends on the opponent.
- Committee ranking from week 10: 40% record, 30% strength of schedule, 20% power rating, 10% conference title, then head-to-head between neighbors (tune).
- An unbeaten power-conference team is never left out of the playoff. Test it.

### 5.4 Playoff formats

One format object: field size, automatic bids, byes, which rounds are at home, and which conferences play a title game.

| | `cfp12` (2026 season) | `cfp24` (2027 on) |
|---|---|---|
| Automatic bids | ACC, Big Ten, Big 12, SEC champions, plus the highest-ranked Group of 6 champion | Same four champions, plus the highest-ranked Group of 6 team |
| Extra rule | Notre Dame is in if ranked in the top 12. Store as `guaranteedIfRanked: ['nd']` | None |
| At-large | The rest | 19 |
| Byes | Seeds 1 to 4 | Seeds 1 to 8 |
| Home games | First round, higher seed | First round (9-16 host 17-24) and second round (1-8 host) |
| After that | Neutral sites | Neutral sites |
| Conference title games | All conferences | None in the four power conferences; Group of 6 keeps them |
| Rounds | 4 | 5 |

Seeds follow the final ranking. Fixed bracket, no reseeding. If the top Group of 6 team or a champion is ranked outside the field, it takes the last seed. A power champion without a title game is decided by conference record, then head-to-head, then committee rank. The real sources do not say whether Group of 6 title games continue or whether the 24-team bracket reseeds; both are our choice.

### 5.5 Recruiting and money (all tune)

- **Class size:** enough for every open spot plus about 10%. Expect 2,400 to 3,200 a year under five-year eligibility.
- **Stars:** about 35 five-stars, 400 four-stars, 1,500 three-stars, the rest two-stars. True freshman OVR averages 73, 67, 57 and 48, give or take 5. Public rank is off by enough that 1 in 4 five-stars is really a four-star talent.
- **Points:** 100 a week, 85 to 120 with staff. Scout 5, 10 or 20 by depth; contact 3; pitch 8; visit 25, up to four at a home game; offer 0, up to 60 open offers.
- **Fit** (0 to 100): the six priorities, each weighted by how much he cares, times how good you are at it. Playing time reads the real depth chart two years out.
- **Interest** moves 8% of the way toward fit each week, plus what you did. A pitch on one of his top two priorities adds 6 to 10. A pitch on his bottom two costs 2. A visit adds 6, 12 if you win.
- **Commit** when his leader passes 70 and leads by 8. Both bars drop slowly so most have picked by week 12. A commit can flip if someone passes his school by 12.
- **Guardrail:** prestige alone must not decide it. A five-star's prestige weight averages 25% and is never above 45%.
- **Budget** in thousands: `1,000 + 17,000 × q²`, where `q = (prestige − 25) / 70`, limited to 0 to 1.
- **Asking prices** in thousands: five-star 600 to 1,500; four-star 100 to 400; three-star 10 to 60; two-star none. A portal starter costs about 1.5 times the same talent out of high school. Good players ask for a raise each winter.

## 6. Tests every stage must keep passing

- **Soak test**, `tests/college/soak.test.ts`: 20 seasons with no user input, on two seeds. Checks: no errors, every roster at 85 or fewer with a full lineup, no duplicate ids, no player on two teams, every season has 12 games a team and one champion, talent bands hold, and budgets below hold. Run 3 seasons in CI and 20 behind an environment variable.
- **Budgets:** league created in under 5 s; a week simmed and saved in under 2 s on desktop; local data under 60 MB at 20 seasons; cloud upload under 5 MB at 10 seasons.
- **BS Football is unchanged:** the seeded snapshots, the calibration test, and all three app builds.
- **Same seed, same league**, after a save and reload mid-season.
- **`npm test` is not run by CI.** CI only lints changed files, checks help sheets and builds. Run the tests yourself and put the result in the PR.

## 7. Working rules

- Everything in spec section 2 still applies: worktree, one PR per step, no bare `Math.random()` in `lib`, no edits to BS Football's save format.
- Update the college help sheet in the same PR as anything a player sees. It currently says games cannot be played.
- Open each page in a real browser at phone and desktop width before opening the PR, and attach screenshots.
- Look: light theme, white rounded cards on a pale background, team-color headers, solid buttons, big tap targets on phones. Use the trade machine page (`/trade-machine`) as the reference. No dark designs.
- Each PR says what a player can now do, what was tested with numbers, what was not tested, and which defaults you assumed.

## 8. Questions for Tyler (none block Stage 1)

1. Real or generic names for bowls and awards? Real or generated coaches?
2. Name and domain?
3. Is Premium one subscription across all three games?
4. Do you want a private Discord test after Stage 2, before recruiting exists, or only once recruiting is in?

## 9. Sources for the real-world rules (read 2026-12-29)

- Five seasons in five years, no redshirts: [CBS Sports, June 23](https://www.cbssports.com/college-football/news/ncaa-five-year-eligibility-rule-college-football-basketball/) and [June 30](https://www.cbssports.com/college-football/news/ncaa-5-for-5-eligibility-winners-losers-college-football-basketball/)
- 2026 playoff bids and the Notre Dame rule: [FootballScoop](https://www.footballscoop.com/2026/08/06/college-football-playoff-announces-format-change-power-4-notre-dame)
- 24-team playoff from 2027: [Saturday Down South](https://www.saturdaydownsouth.com/news/college-football/24-team-college-football-playoff-format-scheduling-details-revealed/)
- ACC schedule: [Fox Sports](https://www.foxsports.com/articles/cfb/accs-shift-to-new-football-scheduling-model-will-have-12-of-17-teams-playing-9-league-games-in-2026). SEC, Big Ten and Big 12 at nine games: [NBC Sports](https://www.nbcsports.com/college-football/news/sec-approves-9-game-conference-schedule-beginning-in-2026-joining-big-ten-and-big-12)
- Overtime: [VAVEL](https://www.vavel.com/en-us/ncaa/2026/11/29/college-football/1279863-college-football-overtime-rules-two-point-shootouts-explained.html), a news explainer. Check the NCAA rulebook before coding step 20a.

Byes for seeds 1 to 4 in the 12-team format and the first-down clock rule come from general knowledge, not these pages. Confirm them.
