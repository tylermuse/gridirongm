# @bs/sport-football

BS Football sport adapter. Implements the `SportAdapter` contract from `@bs/core/adapter` for American football.

## Status

**Being filled in.** This package is becoming the rules of play shared by BS Football (repo root) and BS College Football (`docs/college/BUILD-SPEC.md`, Phase 1). Code moves here unchanged, and the old paths under `src/` re-export it.

| Entry point | What is in it |
|---|---|
| `@bs/sport-football/types` | `Position`, `SubPosition`, `PersonalityTrait`, the sub-position classifiers, `PlayerRatings`, `PlayerStats`, `emptyStats`, `JERSEY_RANGES`, `GameResult`, `ScoringPlay`, `BettingLine`, scheme names, `QBTier`, and `SimPlayer` / `SimTeam` (the parts of a player and a team the engines read) |
| `@bs/sport-football/sim/<module>` | The game engines: `simulate`, `playByPlay`, `liveCoachEngine`, `returns`, `outOfBounds`, `specialTeams`, `lineup`, `defensiveLooks`, `gameRead`, `qbTierPyramid`, `scorebugSituation`, `simTelemetry`, `playCall`. They take `SimPlayer` and `SimTeam` and import nothing from an app. `src/lib/engine/<module>.ts` re-exports each one |
| `@bs/sport-football/players/<module>` | `ratings` (position weights, the OVR formula, rating / body / combine generation), `names`, and `playerCore` (`generatePlayerCore`, the league-neutral generator; BS Football's `generatePlayer` stays in the app and is built from the same pieces) |
| `@bs/sport-football/sim3d/liveSim3d` | The bridge to the 3D chase-cam sim: message types, `toSimPlay`, `toSimTeam`, skin tones. `sim3d/portraits` holds the headshot pool it reads |
| `@bs/sport-football/components/LiveSim3D` | The React component that embeds the sim, and `SIM_BUILD`, the cache-bust tag every app shares. Each app serves its own copy of `public/chase-cam` (see `scripts/sync-chase-cam.mjs`) |

The plan below predates the college project and describes the adapter shape; the college spec is the current plan for what moves and in what order.

## What will live here (Phase 2)

| Source | Adapter capability |
|---|---|
| `src/lib/engine/playerGen.ts` | `playerGen` |
| `src/lib/engine/simulate.ts` | `simEngine.simGame` |
| `src/lib/engine/playByPlay.ts` + `liveCoachEngine.ts` | `liveSim` (optional capability) |
| `src/lib/engine/schedule.ts` | `scheduleGenerator` |
| `src/lib/engine/salary.ts` | `capRules` |
| `src/lib/engine/development.ts` | `developmentSystem` |
| `src/lib/engine/awards.ts` | `awards` |
| `src/lib/engine/coaching.ts` + helpers | `coachingSystem` |
| `src/lib/engine/draftScoutEval.ts`, `draftGrades.ts` | `draftSystem` |

See `../../adapter-spec/football.adapter.ts` for the full mapping table and the eventual export shape.

## What does NOT live here

Sport-agnostic engine modules (negotiation, approval, social, recap, debate, achievements) migrate into `@bs/core` instead. Only football-specific logic ends up in this package.
