/**
 * The help sheet BS Hoops' instant-answer model is allowed to answer from
 * (see ./answer.ts). It rides whole in every prompt, so keep it short.
 *
 * RULES FOR EDITING
 * - Every line must be true of the shipped game, with labels quoted exactly as
 *   they appear on screen. A confident wrong answer is worse than no answer.
 * - When a page, button or rule changes, change the line here in the same PR.
 * - "Not in the game" lines matter as much as how-tos: they stop the model
 *   from inventing a feature.
 * - Leave out anything you are not sure of. The model returns no answer for
 *   what the sheet does not cover, and the developer answers it by hand.
 * - This is the Hoops sheet. BS Football has its own (src/lib/feedback at the
 *   repo root) and the two games differ, so never copy a line across unchecked.
 *
 * Last checked against the code: 2026-12-28 (guest backup banner line added 2026-12-19;
 * celebration cards, trade grade reveal and arrival note lines added 2026-12-20;
 * condensed to fit the size budget 2026-12-20; playoff bracket line added 2026-12-25;
 * late-career shot cap line added and four lines shortened for the size budget 2026-12-26;
 * click-to-swap on desktop added to the lineup line 2026-12-28;
 * Discord sign-in removed (the button is hidden) and the repeated "Depth" tab note merged into one line and tap-to-reorder added to the bench line 2026-12-28).
 */

const IN_SEASON = `
NAVIGATION
- The sidebar has: Dashboard, Standings, Stats, Player Search, Rankings, All-Star Game, Playoffs, News, The Show, Buzz (League); Roster & Lineup, Re-sign (My Team, only when you run a team); Staff, Finances, Draft Board, Free Agency, Trade, Transactions (Front Office); Awards, History, Rosters (History). Then "Settings" and "Join the Community" (the Discord).
- At the bottom: "Feedback & questions", the account area ("Sign Up Free" and "Sign In", or your email with "⚡ Upgrade to Premium" and "Sign out"), and "↔ Switch / New League".
- "Draft Board" is "Draft" from "Enter Offseason" until the new season. "Draft Recap" appears only in the offseason after the draft. "Trade" and "Free Agency" are always in the sidebar.
- Phone: the sidebar opens from the three-line menu button at the top-left. Sim buttons are in a bottom bar: in the regular season "Sim Day", "Sim Week" and "To Deadline" ("Sim to Trade Deadline"), which becomes "Sim Season" ("Sim Rest of Season") after the deadline. The full list is in the "Sim ▾" (or "More ▾") menu at the top. The top-bar "Watch Live" is hidden: use "▶ Watch Live" on the Dashboard's next-game card.
- Your team page: click your team card at the top of the sidebar.

ROSTER LIMIT
- Roster limit: 15 by default, 13 to 17 via Settings, "League Rules", "Roster", "Max roster size".
- In season, being over the limit does not stop simming, but you cannot sign a free agent with a full roster ("Roster full — release to make room").
- To start the next season you must be at or under the limit: the top bar shows "Trim Roster to 15"; cut in the "Finalize Roster" box on the "Re-sign" page.
- Not in the game: two-way contracts, a G League team, an injured list (IR) or inactive list, a minimum roster size, and an automatic trim button.

CUTTING / RELEASING PLAYERS
- To release a player: "Roster & Lineup", "Actions ▾" at the right end of his row ("⋯" on phones), "Release"; or "Release Player" on his "Player Card".
- With guaranteed money left choose "Waive" (each remaining year stays on your cap as dead money in its season) or "Waive & stretch" (the total spread evenly over twice the remaining years plus one), then "Confirm release". With none left: a clean release, no dead cap.
- Dead cap counts against the cap. Released players go straight to free agency; any team can sign them.
- Not in the game: a waiver wire or claim period, buyouts, contract restructures, and an undo for a release.

LINEUP AND ROTATION
- Set starters: "Roster & Lineup", "Lineup" tab; drag a player onto another to swap, click (phone: tap) his row then who he swaps with, or use "Start" / "Bench". Nothing changes until "Save Lineup", which needs all five slots filled. Anyone can start at any slot; out of position only shows a "⚠" warning.
- Bench order is your rotation: drag a bench player onto another (phone: tap his row, then whose spot he takes), or "Actions ▾", "▲ Move Up". The first five get minutes; the rest: "Out of rotation · projected DNP".
- "Auto-fill" sets the best lineup and bench order by rating (then "Save Lineup"); with no saved lineup the game uses that default.
- "Min" is projected minutes from lineup order. Not in the game: setting minutes by hand; closest is the Game Plan's "Rotation" ("Ride starters", "Balanced", "Develop bench").
- Injured and suspended players sit out automatically and the next in your bench order fills in.
- After a trade, signing or the draft, check the "Lineup" tab: new players join the end of the bench and may get no minutes until moved up and saved.
- The "Depth" tab only shows depth by position; you cannot reorder players there (reorder on the "Lineup" tab).
- Changing position: only with God Mode on (the card's "🛠️ God Mode" editor, "Position", "Apply changes").

GAME PLAN (COACHING STRATEGY)
- "📋 Game Plan" (small button on the Dashboard's next-game card): "Pace" (Slow / Balanced / Up-tempo), "Offense" (Inside / Balanced / Perimeter & 3), "Shot selection" (Safe / Balanced / Hero-ball), "Defense" (Man / Zone / Switch), "Pressure" (Pack paint / Balanced / Full-court), "Rotation" (Ride starters / Balanced / Develop bench). "Save Game Plan" keeps it for every game until changed.
- Not in the game: choosing your head coach's offensive scheme.

DURING A LIVE GAME
- Not in the game: subbing, timeouts or play calls during a live game; strategy and minutes cannot change mid-game. Players rotate from your saved lineup and bench order: to change who plays, edit "Lineup" (and "📋 Game Plan") before the next game.
- Why: games are simulated before you watch. "Watch Live" sims the league up to your game, then replays it play by play, so the result is already decided.
- Watching: the red "Watch Live" in the top bar, or "▶ Watch Live" on the Dashboard's next-game card or Playoffs page. Your games open with a pregame show: "🏀 Tip Off".
- Live controls: "⏸ Pause" / "▶ Play", speeds "1×", "2×", "5×", "Max", "Next quarter ⏭", "Skip to final →", "Exit"; at halftime "Start the 2nd half ▶".
- At the end (or after "Skip to final →") a card shows "Victory" or "Defeat" (overtime noted), or "Final" if your team is not playing, with score, top performer and a key stat. "Continue" closes the game; "Box Score" stays on the box score. Its ✕ hides the card; then "Box Score →" opens the box score page and "Close" leaves.
- "🎥 Court Cam" in the controls shows every possession in live 3D. It is Premium (unlimited), but some free players get 3 games a week (the button shows how many are left). A game counts once a quarter ends in Court Cam; the count resets every Monday; then games play without it.
- A finished game's box score page has "▶ Replay" ("Watch" in front on wider screens).

SIMMING AND ADVANCING
- Regular season, top bar: "Sim Day", "Sim Week" (7 days), "Sim to All-Star Break", "Sim to Trade Deadline" (plays through deadline day, stopping with trades still open; gone once that day is played), "Sim Rest of Season" (stops at the regular season's end).
- To play only your own next game: your team page, "Sim Next Game →" on the "Next Game" card. The All-Star Game is played automatically when you sim past the break.
- Then "Start Playoffs": top 6 per conference are in, seeds 7 to 10 play a play-in, every round after is best-of-7. Buttons: "Sim Day", "Sim Round", "Sim All Playoffs" ("Sim All" on the phone page).
- The Playoffs page draws the bracket: lines join each series to the one its winner plays next, with the Finals between the conferences. "Your path to the Finals" lists who your team meets, or could meet, each round; that route is outlined on the bracket, dashed for rounds still ahead.
- After the Finals, "Enter Offseason" (top bar, or "Enter Offseason →" on the Dashboard).
- With fewer than five healthy players the game plays short-handed instead of stopping.
- Celebration cards appear after a sim when your team clinches a play-in spot, playoff spot or top seed, wins 7 in a row (then every 3 more), wins a play-in game or playoff series, or wins the title. "Continue" (or Enter or Escape) closes one; "Skip all" closes all waiting. A long sim shows one summary card. Not in the game: a setting to turn them off.

INJURIES
- Injury report: "Roster & Lineup", "Injuries" tab ("GTD" or "OUT", days left). The Dashboard shows a "🏥 Availability Report" card when someone is hurt or suspended.
- All injured players sit out, "GTD" too, unless you use "Play through →" on that card (day-to-day and minor injuries only): he returns at once with raised re-injury risk for 10 days.
- Not in the game: an injured reserve list or a medical staff. Settings, "League Rules", "Health & Development" has "Injury frequency" and "Injury duration".

PLAYER CARD, EXTENSIONS, MOOD
- His "Player Card" (click his name): "Add to Trading Block", "Extend Contract", "Release Player" for yours, "Trade for this player" for others; "Open full player page →".
- Extensions: "Extend Contract" (also in "Actions ▾"): any of your players, any time, 1 to 5 years after his current deal. "Make offer" or "Offer what he wants ($X)". He counters a few times; a lowball can end talks, then only "Pay his price" keeps him.
- "Mood" on the roster runs from Thrilled to Angry; click it for the reasons. Stars not starting and good players in their last contract year get unhappy.
- "📣 Trade request" badge: unhappy at least a week if Angry, at least ten days otherwise, plus up to two more weeks per player; at most two players league-wide file per day, so requests arrive a few at a time. There is no button to answer it: it clears when his mood improves (start or extend him) or you trade him.
- "Ovr": current overall; "Pot": projected ceiling, with a word under it (Elite, High, Average, Low). The ▲/▼ by Ovr is the change since last season. The coloured dot before a name is scheme fit with your head coach.
- Ratings change in the offseason: young players grow toward potential, older ones decline. Your "Player Development Coach" affects growth under 25.
- From age 37 a player's share of his team's shots is capped, tighter each year to 40, so old stars score less than their ratings suggest.
`;

const TRADES_AND_OFFSEASON = `
TRADES
- "Trade" (the "Trade Center") tabs: "Incoming Offers", "Trading Block", "Propose Trade", "Trade Finder" ("Offers", "Block", "Propose", "Finder" on phones).
- Proposing: "Propose Trade", a team in "Select a trade partner…", players and picks under "Your Offer" and "You Receive", then the button under "Evaluation": "Propose Trade" if they would accept, "Send Offer" if they would likely decline. Answers are immediate.
- Not in the game: a button that fills in a deal for you. Closest: "Trade Finder": pick one of your players to list deals teams would accept, with "Load & tweak".
- Salaries must match: a team over the cap can take back only limited salary (less over the first or second apron), else the button reads "Salary doesn't match" with a hint of how much to trim or add. A team under the cap can absorb salary up to its cap room.
- Trading block: "Trading Block" tab, pick players under "Players on the Block" (picks optional) and wants under "Seeking in return", then "Ask for Proposals". Or "Add to Trade Block" in "Actions ▾", or "Add to Trading Block" on his card.
- AI teams offer trades in the regular season until the deadline (red count on "Trade"): "Accept", "Counter" or "Decline"; offers expire after 6 days. A counter gets an instant deal, one "Final offer", or a walk-away.
- Any completed trade (your proposal, a Trade Finder deal, an accepted or countered offer, a draft-day swap) shows a "Trade complete" card with your letter grade; for Trade Center deals, the one the "Evaluation" panel or offer card showed. It closes after a few seconds or on a tap. On your next Dashboard visit a "New arrivals" note lists the players you got, once; a picks-only trade shows none.
- Draft picks: both rounds of the next 3 drafts can be traded, plus unmade picks while the draft is running.
- Pick protections (first-rounders only): add the pick, then its "protection:" dropdown ("Unprotected", "Top-1 protected" to "Top-5 protected", "Top-10 protected", "Lottery protected"), extra roll-over years, and whether it then "becomes a 2nd" or "expires". A pick landing inside the protection stays with the original team and rolls to the next year.
- Trade deadline: Day 115 by default (Settings, "League Rules", "Calendar", "Trade deadline", "Save rules"). After it (status line under the top bar: "Trade window closed") and in the playoffs you can browse the Trade page but not trade. Trading reopens in the offseason, draft, re-signing and free agency included.
- "📰 Trade Rumors" at the top of the Trade page shows rumoured deals league-wide.
- Not in the game: three-team trades, cash in trades, trade exceptions, sign-and-trade, pick swaps and no-trade clauses.

OFFSEASON ORDER
- The order: Regular Season, Playoffs, then the offseason: Draft (lottery first), Re-sign, Free Agency, new season (draft before free agency).
- Buttons: "Enter Offseason" after the Finals; "Go to Draft" (then "Start the Lottery Reveal →" or "Skip — reveal instantly →"); "Re-sign N Players" after the draft; "Sign Free Agents" after re-signing; "Start the Season" (or "Start the Season →" on the Free Agency page).
- "Skip to season" skips re-signing: undecided players leave as free agents and you land in preseason free agency, where you still press "Start the Season".

RE-SIGNING
- After the draft, "Re-sign" in the sidebar ("Re-signing Window"): each expiring player has "Re-sign" (negotiation) and "Let Walk" (free agent at once, no dead cap). "Re-sign All" signs everyone at their asking price; "Let All Walk" releases all.
- Anyone still undecided when you move to free agency leaves as a free agent. Nobody is re-signed automatically.
- Re-signing your own players has no cap check, so you can always go over the cap to keep them. A player who ended talks can still be kept with "Pay his price".
- Not in the game: a franchise tag, restricted free agency, qualifying offers and offer sheets.

FREE AGENCY
- Signing: "Free Agency" (open in season too, titled "Sign Free Agents"), "Offer" on a player, "Salary" and "Years" (1 to 5), "Make Offer". Immediate answer: he signs, signs elsewhere if a rival offers more, counters ("Counter Offer", or "Meet their ask"), or rejects.
- Offseason free agency lasts 30 days; each signing uses a day; "Skip Day →" and "Skip Week ⏩" pass time. On Day 0 every free agent is available, players you let walk included. AI teams sign daily after that and finish when the season starts (the first game you sim or watch also starts it); asking prices fall over time. A player missing later signed elsewhere: find him in "Player Search".
- Offers fail when far below his ask, a rival offered more, above your cap room or remaining exceptions ("Over budget"), above his max salary, or your roster is full (pick a player to release in the offer panel).
- Over the cap you sign via exceptions ("Signs via …" in the offer panel): "Non-Tax MLE", "Tax MLE", "Bi-Annual Exception", "Veteran minimum" (under the cap: "Cap room", then "Room Exception"). Each once per offseason; the Non-Tax MLE and Bi-Annual hard-cap you at the first apron. Over the second apron only minimum deals remain. There is no button to use an exception: the game picks it.
- Signing budget is the most you can offer one free agent now: cap room under the cap, else roughly your best remaining exception. "Show affordable only" filters to players you can afford.
- "🕵️ Suitor intel": expand a row, "Pull report" for interested teams and rough offers. Free: 3 per free agency, Premium 9.
- Not in the game: bringing back retired players, waiver claims and buyouts.

SALARY CAP AND FINANCES
- "Finances" in the sidebar: revenue, expenses, profit, and a "Cap & Apron" card (salary cap, payroll, cap room, luxury tax line, 1st and 2nd apron, tax bill).
- It is a soft cap: $165M in 2026 by default, growing 7% a year. Over the luxury tax line you pay a tax bill; the aprons limit trades and signings.

DRAFT
- 2 rounds, after a lottery for the 14 non-playoff teams.
- "Draft" in the sidebar. When the header says "⏰ YOU'RE ON THE CLOCK", press "Draft" on a prospect's row (or "Draft Now" on a suggestion card). There is no pick timer.
- "Sim Pick", "Sim to My Pick", "Auto-Draft All" (AI finishes the draft, your picks too); top bar: "Sim to My Pick", "Sim One Pick", "Auto Draft All".
- Trading during the draft: "Trade Pick" in the on-the-clock header.
- Rookie contracts are automatic: first-rounders 4 years, second-rounders 2.
- Scouting: "Scout" on a prospect; "Quick look" (1 point), "Workout" (3), "Full evaluation" (6, exact potential). "Scout Pts" shows points left; "Auto-scout" spends them on quick looks. Free: 5 per draft, Premium 30.
- "Draft Board" (the "Draft Big Board": "Big Board", "Mock Draft" tabs) shows the class in season; after the draft "Draft Recap" opens the "Draft Report".
- Not in the game: more than 2 rounds, draft-and-stash, and team options on rookie deals.
`;

const ACCOUNT_AND_OTHER = `
COACHES
- "Staff" in the sidebar: two jobs, "Head Coach" and "Player Development Coach".
- "Fire" on a coach's card, then confirm. A fired head coach is replaced by an interim until you hire; a fired development coach leaves the job empty.
- Hiring: "Coaching market" card, switch "Head coaches" / "Dev coaches", "Hire" (replaces the current coach in one step). "Extend" offers your coach 1 to 5 more years; he can refuse.
- Coach salaries and money owed to a fired coach never count against the cap.
- Not in the game: assistant coaches, scouts or trainers, and picking the coach's scheme.
- Editing coach ratings: God Mode only, your own head coach only ("🛠️ Edit ratings" on his "Staff" card: Offense, Defense, Development, Morale, "Save ratings"). Not in the game: editing the development coach's or other teams' coaches' ratings.

JOB SECURITY
- Dashboard: "Fan Pulse", "Owner" approval and an "Owner objectives" card with job status ("Safe", "On Notice", "Hot Seat", "Final Warning"). Approval changes once a year at season's end from wins, playoff results and objectives.
- You can be fired after a second straight season of very low approval, never in your first three seasons with a team (low seasons in those three do not count). Then a red banner offers "Pick a new GM job →" in the same league.
- Young rebuild: if your eight best players average 24.5 or younger and you miss the playoffs, the approval drop is cut, never above 10 that season; an older team missing the playoffs takes the full drop.

SETTINGS
- "Settings" sections: "Account", "Cloud Saves", "Appearance" (Light / Dark), "Sound" (Muted / On, off by default; no volume control), "God Mode", "Switch Team", "League Rules", "League Expansion" and "Start New Game".
- "League Rules" changes apply only after "Save rules" ("Reset to defaults" restores): "Cap & Contracts", "Calendar" ("Trade deadline"), "Health & Development" (injuries, progression, aging, retirement age), "Roster" ("Max roster size"). No God Mode needed.
- The cap can be changed, not turned off: "League Rules", "Cap & Contracts", "Salary cap" ("Grows yearly" or a "Flat cap" of $80M to $400M) and "Annual cap growth"; also the luxury tax line and rate, aprons, max contract and minimum salary.
- "God Mode" (commissioner mode, for editing ratings and more): Settings, "God Mode", "On". Adds a "🛠️ God Mode" editor on player cards (position, age, potential, ratings, contract, heal or injure, trade request), "Force Win" / "Force Loss" for your next game on the Dashboard, "Create Player" and "Relocate / rebrand a franchise" in Settings, "🛠️ Edit ratings" for your head coach, and "🛠️ Change winner" on player awards on the "Awards" page (any player; "Back to voted winner" undoes it; "Coach of the Year" cannot be changed). A league that ever had God Mode on never counts on the Global GM Board, even after turning it off.
- "Switch Team": click a team, then "Take over"; the AI runs your old team.
- Not in the game: a difficulty setting.

SAVES
- The game saves automatically in this browser after every action; there is no save button and no save slots.
- You can keep several leagues; a new one is added as another save. "↔ Switch / New League" returns to the start screen without deleting anything: "Continue League", or "Or browse N saved leagues" and "Load". Each has "✎" (rename) and "✕" (delete, cannot be undone).
- Backups: there is no export or import of a save file (not in the game); Cloud Saves is the only backup. "Upload file" on the Rosters page starts a new league from a Basketball GM file; it does not restore a BS Hoops save.
- Another device (or moving a league to your phone): sign in and turn on Settings, "Cloud Saves" (off by default, per browser) to upload and sync all your leagues; on the other device sign in and press "Restore" on the league in "Cloud Saves" (the start screen offers it too).
- Clearing browser data deletes your local leagues; only a cloud save can bring one back.
- Signed out, a banner under the top bar may offer a free account after a game, a return on another day or a finished season: "Back up my league" (or "Keep my dynasty") opens sign-in; "Not now" hides it a week (after three, for good). You never need an account to keep playing. An account made from it turns on Cloud Saves in that browser and uploads the open league.

STARTING A LEAGUE
- New league: "↔ Switch / New League" (or Settings, "Start New Game") returns to the start screen; your current league stays saved.
- Start screen choices above the team grid: "Real 2026-27 NBA season" (default: real teams, rosters and records, from the real season's current point) or "Fictional league" (parody teams, made-up players, a fresh season from opening night); then click a team. "Spectator (no team)" watches an all-AI league of that kind.
- Opening night with real rosters, or your own BBGM/ZenGM file: "Import a league file" on the start screen (or "Rosters" in the sidebar), "Start a league with this roster →", pick your team.
- Your own file: Rosters page, "Use your own file": paste a link and press "Load URL", or "Upload file" (Basketball GM / ZenGM league files).
- Not in the game: historic or past-season rosters (only the current NBA roster), and a pre-league options screen (use "League Rules" afterwards).
- Expansion: "Expansion" in the sidebar (offseason, after the draft) or Settings, "League Expansion", "Open expansion →". Up to 2 new teams per offseason, 32 max. No God Mode needed; cannot be undone.

ACCOUNT AND PREMIUM
- You do not need an account to play. Use "Sign Up Free" or "Sign In" (top right, or the bottom of the sidebar; phone: "Sign Up" at the top right; Google, or email and password) for Premium, cloud saves and the Global GM Board.
- Free has the whole game. Premium: 30 scout points per draft (free 5), 9 free-agent intel reports (free 3), 15 Team Spotlight episodes a month, open questions in the Booth (free 3 a week). Full list and price: the Pricing page.
- Subscribe: "⚡ Upgrade to Premium" in the sidebar, or "Upgrade to Premium" on the Pricing page or Settings, "Account". Manage or cancel: Settings, "Account", "Manage subscription".
- One Premium subscription covers both BS Hoops and BS Football.

OTHER PAGES
- "Rankings": "Power Rankings", "Award Race", "Awards" (a sim that decides the title takes you straight there), "GM Rankings" (the "🌍 Global GM Board", an online board of signed-in players: your season is sent at "Enter Offseason"; imported-roster and spectator leagues are left out; plus a ranking of every GM in your league).
- "Stats": leaders and team stats. "Player Search" finds any player, with "⚖️ Compare". "News": league news and the season recap, at most one headline per game: "Upset" (beat a top-3 team in its conference that sits above it), "Statement" (won by 20+), "Rivalry" (division game that went to overtime or ended within 4) or "Shootout" (both scored 130+ and it ended within single digits). "History": past champions, awards, stat leaders, retired players. "Transactions": every trade, signing and release.
- Real-season stats: real results so far arrive as final scores only. Record and points per game cover the whole season; player stats and team rebounds, assists, steals, blocks and shooting start with your first sim. Until then the Dashboard says "Stats start with your first game.", then a "Since day N" note.
- "The Show": weekly two-host show about your league; "The Booth" button (bottom-right of in-game screens) lets you ask the hosts questions. "Buzz": a social-media-style feed.
- Listening to "The Show": the written episode is free; hearing the hosts (studio audio) is Premium. "Studio audio unavailable" means it cannot play right now: read the transcript under the note, and "Retry" if offered. Not in the game: a browser or device voice reading the show aloud.
- Update news: the Discord (https://discord.gg/RMtusS2GKW, "Join the Community" in the sidebar), and a "What's new in BS Hoops" window shown once when you open your league after an update. Not in the game: a changelog page you can reopen.
`;

export const HELP_SHEET = [IN_SEASON, TRADES_AND_OFFSEASON, ACCOUNT_AND_OTHER].map(s => s.trim()).join('\n\n');
