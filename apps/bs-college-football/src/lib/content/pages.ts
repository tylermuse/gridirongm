/**
 * Landing pages people find through search (/vs, /alternatives, /best, /for,
 * /glossary). Same structure as BS Football's src/lib/content/pages.ts and
 * BS Hoops's apps/bs-basketball/src/lib/content/pages.ts.
 *
 * RULES FOR EDITING
 * - Every claim about this game must be true of the shipped game. The help
 *   sheet (src/lib/feedback/helpSheet.ts) is the reference, including its
 *   "NOT IN THE GAME YET" list. When the game changes, change the page.
 * - Facts about other games stick to widely known, stable details: who makes
 *   it, what it runs on, how it is played. No prices and no version numbers.
 *   Checked against the makers' own pages in December 2026.
 * - Never name a real player. School names are fine.
 * - A page whose schema is 'FAQ' needs an h2 "Frequently Asked Questions"
 *   followed by h3 questions; the renderer builds its structured data from it.
 * - Every internal link must point at a page that exists
 *   (tests/college/publicPages.test.ts checks).
 */
import { APP_NAME as N } from '../config';

export interface SEOPage {
  section: 'vs' | 'alternatives' | 'for' | 'glossary' | 'best';
  slug: string;
  title: string;
  seoTitle: string;
  metaDescription: string;
  keywords: string[];
  content: string;
  internalLinks: { label: string; href: string }[];
  schema?: 'FAQ' | 'Article';
}

const UPDATED = '<p><em>Last updated December 2026.</em></p>';

export const seoPages: SEOPage[] = [
  // ─── vs ────────────────────────────────────────────────────────────────
  {
    section: 'vs',
    slug: 'ea-sports-college-football',
    title: `${N} vs EA Sports College Football`,
    seoTitle: `${N} vs EA Sports College Football (2026)`,
    metaDescription:
      'A free browser college football GM sim compared with EA Sports College Football and its Dynasty mode: price, platform, recruiting, the portal and the games.',
    keywords: ['ea sports college football alternative', 'college football dynasty mode comparison', 'bs college football vs ea sports college football', 'college football gm simulator'],
    schema: 'FAQ',
    internalLinks: [
      { label: 'A free alternative to Dynasty mode', href: '/alternatives/ea-sports-college-football' },
      { label: 'Best college football sim games', href: '/best/college-football-sim-games' },
      { label: 'What is a college football GM simulator?', href: '/glossary/college-football-gm-simulator' },
      { label: 'How recruiting works', href: '/blog/how-recruiting-works' },
    ],
    content: `
${UPDATED}

<h2>The short version</h2>
<p>EA Sports College Football is the big-budget game. You play the games on the field with a controller, in licensed stadiums with real uniforms and a broadcast-style presentation, and its Dynasty mode lets you run a program between games. ${N} is a free management sim that runs in a web browser. You are the general manager of a program, you never hold a controller, and a whole season can go by in minutes. They scratch different itches, and plenty of people will want both.</p>

<h2>At a glance</h2>
<table>
  <thead><tr><th>&nbsp;</th><th>${N}</th><th>EA Sports College Football</th></tr></thead>
  <tbody>
    <tr><td>Price</td><td>Free</td><td>A paid game with a new edition each year</td></tr>
    <tr><td>Where it runs</td><td>Any modern browser on a computer, tablet or phone. Nothing to install.</td><td>PlayStation and Xbox consoles and PC, plus a separate mobile game</td></tr>
    <tr><td>Your role</td><td>General manager of one program</td><td>A coach in Dynasty, or a player in Road to Glory</td></tr>
    <tr><td>The games</td><td>Simulated. Watch one live, call your offense's plays, or sim the week.</td><td>Played on the field with a controller, or simulated</td></tr>
    <tr><td>Recruiting</td><td>About 3,200 prospects a class, weekly points, six actions and hidden priorities</td><td>A full recruiting system inside Dynasty</td></tr>
    <tr><td>Transfer portal</td><td>A ten-day window every winter</td><td>Yes, inside Dynasty</td></tr>
    <tr><td>Schools</td><td>138 programs by real name and conference. No logos, mascots or player photos.</td><td>Officially licensed schools, stadiums and uniforms</td></tr>
    <tr><td>A season takes</td><td>Minutes if you sim it, an evening if you watch your games</td><td>Many hours if you play each game</td></tr>
  </tbody>
</table>

<h2>How the games are played</h2>
<p>This is the biggest difference. In EA's game the football itself is the point: you read the defense, throw the ball and make the tackle. In ${N} the football is the result of your decisions. Games are simulated play by play. You can sim a week in a click, or open your next regular-season game to watch it live on the field, in a play-by-play list or in a 3D view. If you want a hand in it, switch Live Coach on and call your offense's plays: run or pass, punt or go for it on fourth down, the extra point or a two-point try.</p>
<p>Two limits to know about. Calling the defense is not in the game yet, and postseason games are simulated rather than watched live.</p>

<h2>Recruiting, the portal and NIL</h2>
<p>Both games build a program the way real ones are built now. In ${N} every season brings a new class of about 3,200 high school prospects rated two to five stars. You get about 120 recruiting points a week to spend on six actions: scout, contact, offer, visit, pitch and an NIL offer. Every prospect has six priorities you cannot see until you scout him, and other programs recruit him with the same tools, so commitments can flip right up to signing day.</p>
<p>Each winter the transfer portal opens for ten days, and your yearly NIL money is split three ways: keeping your own players, the portal and recruits. You set that split before week 1 and live with it for the year.</p>

<h2>What EA does that this game does not</h2>
<ul>
  <li>On-field gameplay. If you want to play the downs yourself, EA's game is the one.</li>
  <li>Licensed presentation: stadiums, uniforms, logos and broadcast-style production. ${N} has school names and colors only.</li>
  <li>A player career mode and online play against other people.</li>
</ul>

<h2>What this game does that EA's does not make easy</h2>
<ul>
  <li>It is free and needs no console, no gaming PC and no install. It runs in a browser tab, including on a phone.</li>
  <li>It is fast. Sim a season in minutes and get to the part you like: the recruiting board, the portal, the depth chart.</li>
  <li>Your own job is on the line. Each school expects a number of wins. Fall well short three seasons running and you are fired and must take a job at a smaller program. Beat expectations and a bigger school may offer you its job.</li>
  <li>Every season ends with a draft class you can load into BS Football, our pro football GM game, and draft the players you developed.</li>
</ul>

<h2>Which one should you play?</h2>
<p>Play EA Sports College Football if the on-field game and the licensed atmosphere are what you are after. Play ${N} if you mostly want the front-office side, if you do not own a console or gaming PC, or if you want something you can open in a browser tab for ten minutes. If you like both sides, they do not compete for the same hour of your day.</p>

<h2>Frequently Asked Questions</h2>
<h3>Is ${N} a replacement for EA Sports College Football?</h3>
<p>No. It is a management sim, not an on-field football game. It covers the program-building part of a dynasty: recruiting, the transfer portal, NIL money, the depth chart, staff and your own job security.</p>
<h3>Does ${N} use real teams and players?</h3>
<p>It has 138 college football programs under their real names and conferences, and a new league starts from each program's real 2026 roster. Player ratings are made by the game, not taken from real life. There are no school logos, mascot images or player photos.</p>
<h3>Is it really free?</h3>
<p>Yes. The game is free to play in your browser and an account is optional. Members with a BS Football or BS Hoops Premium subscription also get every game in the 3D view and a weekly Team Spotlight show; free players can be limited to three 3D games a week.</p>
<h3>Can I play it on a phone?</h3>
<p>Yes. It runs in any modern browser on a phone, tablet or computer. Sign in and turn on cloud saves to carry a league from one device to another.</p>
`,
  },
  {
    section: 'vs',
    slug: 'retro-bowl-college',
    title: `${N} vs Retro Bowl College`,
    seoTitle: `${N} vs Retro Bowl College (2026 Comparison)`,
    metaDescription:
      'Retro Bowl College is arcade football for phones. This is a free browser sim where you run a program: recruiting, the transfer portal, NIL and the depth chart.',
    keywords: ['retro bowl college alternative', 'games like retro bowl college', 'bs college football vs retro bowl college', 'college football management game'],
    schema: 'FAQ',
    internalLinks: [
      { label: 'Best college football sim games', href: '/best/college-football-sim-games' },
      { label: `${N} vs EA Sports College Football`, href: '/vs/ea-sports-college-football' },
      { label: 'For fans who follow recruiting', href: '/for/recruiting-fans' },
      { label: 'Your first season', href: '/blog/your-first-season' },
    ],
    content: `
${UPDATED}

<h2>The short version</h2>
<p>Retro Bowl College, from New Star Games, is a pixel-art arcade football game for phones. You throw the passes and run the ball yourself, and the team management between games is deliberately light. ${N} is the other half of college football: you run the program as its general manager and the games are simulated. If you want quick on-field fun, play Retro Bowl College. If you want to recruit a class, work the transfer portal and keep your job, play this.</p>

<h2>At a glance</h2>
<table>
  <thead><tr><th>&nbsp;</th><th>${N}</th><th>Retro Bowl College</th></tr></thead>
  <tbody>
    <tr><td>Kind of game</td><td>Management sim</td><td>Arcade football with light management</td></tr>
    <tr><td>Where it runs</td><td>Any modern browser, on a phone, tablet or computer</td><td>iPhone, iPad and Android</td></tr>
    <tr><td>What you control</td><td>Recruiting, the portal, NIL money, the depth chart, staff. Optionally your offense's play calls.</td><td>Your offense on the field, with your own thumbs</td></tr>
    <tr><td>Teams</td><td>138 programs by real name and conference</td><td>250 college teams without official licenses</td></tr>
    <tr><td>Recruiting</td><td>About 3,200 prospects a class, with stars, visits, offers and commitments that can flip</td><td>A simple roster and recruiting screen</td></tr>
    <tr><td>Look</td><td>Tables, a play-by-play field and an optional 3D game view</td><td>Retro pixel art</td></tr>
  </tbody>
</table>

<h2>Two different jobs</h2>
<p>In Retro Bowl College you are effectively the quarterback. A game takes a few minutes and what matters is whether you hit the open receiver. In ${N} you are the general manager. What matters is whether you signed that receiver two years ago, whether he stayed out of the transfer portal, and whether your position coach made him better each offseason.</p>
<p>You can still get close to the action here. Open your next game with Watch Live and you see every play on the field and in a play-by-play list, with a 3D view if you want it. Switch Live Coach on and you call your offense's plays. But you never control a player directly.</p>

<h2>How deep the program-building goes</h2>
<ul>
  <li><strong>Recruiting:</strong> about 120 points a week to spend on six actions, a board of up to 35 prospects, and rivals recruiting the same players with the same tools.</li>
  <li><strong>Signing day:</strong> commitments are promises until then. A few prospects flip on the day, and every class in the country gets a rank.</li>
  <li><strong>The transfer portal:</strong> a ten-day window each winter where you can offer up to 12 players at once, and some of your own players leave.</li>
  <li><strong>NIL money:</strong> a yearly budget from $1M to $18M depending on the program, split between keeping players, the portal and recruits.</li>
  <li><strong>Your job:</strong> each school expects a number of wins. Three bad seasons in a row and you are fired.</li>
</ul>

<h2>Which one should you play?</h2>
<p>They fit different moments. Retro Bowl College is a great five-minute game on a phone. ${N} is for the fan who reads recruiting rankings in February and wants to build a roster over several seasons. Both are easy to start, and nothing stops you from playing both.</p>

<h2>Frequently Asked Questions</h2>
<h3>Can I play the games myself in ${N}?</h3>
<p>Not with a controller or your thumbs. Games are simulated. You can watch your regular-season games live and, with Live Coach on, call your offense's plays.</p>
<h3>Does ${N} work on a phone like Retro Bowl College does?</h3>
<p>Yes. It runs in your phone's browser with no app to install. Leagues are saved in the browser, and signing in lets you keep a copy on your account.</p>
<h3>Is ${N} free?</h3>
<p>Yes. It is free to play and an account is optional.</p>
`,
  },
  {
    section: 'vs',
    slug: 'football-coach-college-dynasty',
    title: `${N} vs Football Coach: College Dynasty`,
    seoTitle: `${N} vs Football Coach: College Dynasty (2026)`,
    metaDescription:
      'Two college football management sims compared: Football Coach: College Dynasty on Steam, and a free browser game with 138 real programs.',
    keywords: ['football coach college dynasty alternative', 'games like football coach college dynasty', 'college football management sim', 'college football gm simulator'],
    schema: 'FAQ',
    internalLinks: [
      { label: 'Best college football sim games', href: '/best/college-football-sim-games' },
      { label: 'College football games for PC', href: '/best/college-football-games-for-pc' },
      { label: 'What is a college football GM simulator?', href: '/glossary/college-football-gm-simulator' },
      { label: 'The transfer portal, explained', href: '/glossary/transfer-portal' },
    ],
    content: `
${UPDATED}

<h2>The short version</h2>
<p>These two are the same kind of game: text-and-tables college football management, where the fun is in building a program over many seasons. Football Coach: College Dynasty is a desktop game for Windows and Mac sold on Steam, with a large play-calling library and plenty of league settings. ${N} is free, runs in a web browser with nothing to install, and starts from 138 real programs and their 2026 rosters. If you like one, you will probably like the other.</p>

<h2>At a glance</h2>
<table>
  <thead><tr><th>&nbsp;</th><th>${N}</th><th>Football Coach: College Dynasty</th></tr></thead>
  <tbody>
    <tr><td>Price</td><td>Free</td><td>Sold on Steam</td></tr>
    <tr><td>Where it runs</td><td>Any modern browser, including on a phone</td><td>Windows and Mac, through Steam</td></tr>
    <tr><td>Your role</td><td>General manager of one program, with a head coach and nine assistants under you</td><td>A coach or a school</td></tr>
    <tr><td>Starting point</td><td>138 real programs with real 2026 rosters and head coaches</td><td>See its store page for what ships with the game</td></tr>
    <tr><td>Play calling</td><td>Optional: call your offense's plays in a live game</td><td>A large library of offensive and defensive plays</td></tr>
    <tr><td>Customizing a league</td><td>A new league starts from the real 2026 season</td><td>League settings, plus import and export of league data</td></tr>
    <tr><td>Watching games</td><td>A field view, play by play, and an optional 3D view</td><td>See its store page</td></tr>
  </tbody>
</table>

<h2>Where ${N} is the better fit</h2>
<ul>
  <li><strong>You want to start now.</strong> There is nothing to buy or install. Pick a school and you are in a league in about a minute, on whatever device is in front of you.</li>
  <li><strong>You want the real schools from the first click.</strong> Every league starts with 138 programs under their real names and conferences, with real 2026 rosters and real head coaches. Ratings are made by the game.</li>
  <li><strong>You want to watch.</strong> Open your next game and see it play out on the field, or in a 3D view.</li>
  <li><strong>You follow the draft too.</strong> Every season produces a draft class you can load into BS Football and draft from.</li>
</ul>

<h2>Where Football Coach: College Dynasty is the better fit</h2>
<ul>
  <li><strong>You want to call both sides of the ball</strong> from a deep playbook. Here you can call your offense only, and calling the defense is not in the game yet.</li>
  <li><strong>You like to tune the rules</strong> of your league or move league data in and out.</li>
  <li><strong>You prefer a desktop app</strong> that lives in your Steam library.</li>
</ul>

<h2>What they share</h2>
<p>Both are about the long game: recruiting classes, player development, transfers and the slow work of turning a middling program into a contender. Neither asks you to play the downs yourself. If that loop is what you enjoy, the cheapest way to compare them is to open this one in a browser tab and play a season.</p>

<h2>Frequently Asked Questions</h2>
<h3>Is ${N} available on Steam?</h3>
<p>No. It is a website. Open it in a browser and play; there is nothing to download.</p>
<h3>Can I import or edit teams in ${N}?</h3>
<p>Not today. A new league starts from the real 2026 programs and rosters.</p>
<h3>Does ${N} have the transfer portal and NIL?</h3>
<p>Yes. The portal opens for ten days each winter, and each program has a yearly NIL budget that you split between keeping players, the portal and recruits.</p>
`,
  },

  // ─── alternatives ──────────────────────────────────────────────────────
  {
    section: 'alternatives',
    slug: 'ea-sports-college-football',
    title: 'A free alternative to EA Sports College Football Dynasty mode',
    seoTitle: 'Free EA Sports College Football Alternative in Your Browser',
    metaDescription:
      'The dynasty-building part of college football without buying a game or a console: recruit, work the transfer portal and spend NIL money, free in your browser.',
    keywords: ['ea sports college football alternative', 'free college football dynasty game', 'college football dynasty browser game', 'college football game without console'],
    schema: 'FAQ',
    internalLinks: [
      { label: `${N} vs EA Sports College Football`, href: '/vs/ea-sports-college-football' },
      { label: 'An NCAA Football 14 dynasty alternative', href: '/alternatives/ncaa-football-14-dynasty' },
      { label: 'Browse all 138 programs', href: '/programs' },
      { label: 'NIL money, explained', href: '/blog/nil-money-explained' },
    ],
    content: `
${UPDATED}

<h2>Why people look for an alternative</h2>
<p>EA Sports College Football is a very good football game. It is also a paid game that wants a console or a capable PC and a free evening. A lot of people only want one part of it: Dynasty mode, and within that the part between the games. Recruiting. The transfer portal. Deciding who starts. Seeing where your class ranks.</p>
<p>${N} is that part, on its own, free, in a browser tab.</p>

<h2>What you get</h2>
<ul>
  <li><strong>138 real programs.</strong> Take over any of them, from a national power to a school that expects six wins. Each starts from its real 2026 roster and head coach.</li>
  <li><strong>Recruiting with stakes.</strong> About 3,200 prospects a class, six actions to spend weekly points on, visits that go better when you win, and commitments that rivals can flip.</li>
  <li><strong>The transfer portal.</strong> Ten days each winter. Some of your players leave, and you can offer up to 12 at a time from every other roster.</li>
  <li><strong>NIL money.</strong> A yearly budget that you split between keeping your players, the portal and recruits.</li>
  <li><strong>A real season.</strong> Twelve games, conference championships, a weekly Top 25, a playoff, bowl games and awards.</li>
  <li><strong>A job to keep.</strong> Miss your school's expectations badly three years running and you are fired. Beat them and bigger schools call.</li>
</ul>

<h2>What you give up</h2>
<p>It is fair to be plain about this. You do not play the downs: games are simulated, and the most you can do in one is call your offense's plays. There are no licensed stadiums, uniforms, logos or player photos. There is no online play against other people. If those are why you love EA's game, this is a companion to it, not a substitute.</p>

<h2>How fast it goes</h2>
<p>A week is one click. A season is one click if you want it to be. That speed is the point: in an hour you can recruit a class, play a season, lose three starters to the portal, replace them and find out whether your quarterback of the future was worth the points you spent on him.</p>

<h2>Frequently Asked Questions</h2>
<h3>Do I need to download anything?</h3>
<p>No. ${N} runs in a web browser on a computer, tablet or phone.</p>
<h3>Do I need an account?</h3>
<p>No. Leagues are saved in your browser. A free account adds cloud saves, so you can pick a league up on another device.</p>
<h3>Can I watch my games?</h3>
<p>Yes. Your regular-season games can be watched live, play by play, with an optional 3D view. Postseason games are simulated.</p>
<h3>Can I be the head coach and call plays?</h3>
<p>You are the general manager, with a head coach working for you. In a live game you can switch Live Coach on and call your offense's plays. Calling the defense is not in the game yet.</p>
`,
  },
  {
    section: 'alternatives',
    slug: 'ncaa-football-14-dynasty',
    title: 'An NCAA Football 14 dynasty alternative you can play today',
    seoTitle: 'NCAA Football 14 Dynasty Alternative, Free in Your Browser',
    metaDescription:
      'Miss NCAA Football 14 dynasty mode? This free browser sim has the recruiting grind plus the transfer portal, NIL money and a playoff.',
    keywords: ['ncaa football 14 dynasty alternative', 'games like ncaa football 14', 'ncaa 14 dynasty mode browser', 'college football dynasty simulator'],
    schema: 'FAQ',
    internalLinks: [
      { label: 'A free alternative to EA Sports College Football', href: '/alternatives/ea-sports-college-football' },
      { label: 'Best college football sim games', href: '/best/college-football-sim-games' },
      { label: 'How recruiting works', href: '/blog/how-recruiting-works' },
      { label: 'How the transfer portal works', href: '/blog/how-the-transfer-portal-works' },
    ],
    content: `
${UPDATED}

<h2>Why NCAA Football 14 still gets played</h2>
<p>NCAA Football 14 came out in 2013 for the PlayStation 3 and Xbox 360 and was the last game in EA's old college series before an eleven-year gap. People kept their consoles for it, mostly because of dynasty mode: take over a small school, recruit better than you should, and climb.</p>
<p>The trouble is that it needs hardware from 2013, and college football has changed since then. The game predates the College Football Playoff, the transfer portal and NIL.</p>

<h2>The same loop, in a browser</h2>
<p>${N} is built around the loop that made that dynasty mode hard to put down:</p>
<ul>
  <li><strong>Pick any program.</strong> 138 of them, by real name and conference, starting from real 2026 rosters.</li>
  <li><strong>Recruit every week.</strong> You get about 120 points to spend on a board of up to 35 prospects: scout, contact, offer, visit, pitch, or put NIL money on the table.</li>
  <li><strong>Watch your class come together.</strong> Commitments are promises, rivals can flip them, and signing day settles it with a national class ranking.</li>
  <li><strong>Develop players.</strong> Players improve each offseason, most in their first years, and your position coaches make a difference.</li>
  <li><strong>Climb.</strong> A program's prestige follows its results, and a good season can bring a job offer from a bigger school.</li>
</ul>

<h2>What is new since 2013</h2>
<table>
  <thead><tr><th>&nbsp;</th><th>NCAA Football 14</th><th>${N}</th></tr></thead>
  <tbody>
    <tr><td>Postseason</td><td>The bowl system of its day</td><td>A 12-team playoff in the 2026 season and a 24-team playoff from 2027, plus bowl games</td></tr>
    <tr><td>Transfers</td><td>Before the portal existed</td><td>A ten-day transfer portal every winter</td></tr>
    <tr><td>Player money</td><td>Before NIL existed</td><td>A yearly NIL budget split between keeping players, the portal and recruits</td></tr>
    <tr><td>Rosters</td><td>From 2013</td><td>Real 2026 rosters, with ratings made by the game</td></tr>
    <tr><td>Hardware</td><td>PlayStation 3 or Xbox 360</td><td>Any modern browser</td></tr>
  </tbody>
</table>

<h2>What is different</h2>
<p>The big one: you do not play the games on the field. They are simulated, and you can watch your regular-season games live and call your offense's plays if you like. There are also no stadiums, uniforms or logos. What you get in exchange is speed. A season that took weeks of evenings on a console takes as long here as you want it to.</p>

<h2>Frequently Asked Questions</h2>
<h3>Is this an official NCAA or EA game?</h3>
<p>No. ${N} is an independent simulation. It is not affiliated with the NCAA, EA Sports, any conference or any school.</p>
<h3>Can I start at a small school and work up?</h3>
<p>Yes. Start anywhere. After a season better than your school expected, a bigger school with an opening may offer you its job, and you can take it.</p>
<h3>Is there a coaching carousel?</h3>
<p>Yes. Each winter head coaches are fired, retire and get hired away, and you can replace your own head coach or assistants.</p>
<h3>Does it cost anything?</h3>
<p>No. It is free to play, and you do not need an account to start.</p>
`,
  },

  // ─── best ──────────────────────────────────────────────────────────────
  {
    section: 'best',
    slug: 'college-football-sim-games',
    title: 'The best college football sim games in 2026',
    seoTitle: 'Best College Football Sim Games in 2026: Dynasty and Management',
    metaDescription:
      'The college football games worth your time in 2026, from EA Sports College Football to free browser management sims, with what each one is best at.',
    keywords: ['best college football sim games', 'college football simulation games', 'college football dynasty games', 'college football management games'],
    schema: 'FAQ',
    internalLinks: [
      { label: 'College football games for PC', href: '/best/college-football-games-for-pc' },
      { label: `${N} vs EA Sports College Football`, href: '/vs/ea-sports-college-football' },
      { label: `${N} vs Retro Bowl College`, href: '/vs/retro-bowl-college' },
      { label: `${N} vs Football Coach: College Dynasty`, href: '/vs/football-coach-college-dynasty' },
    ],
    content: `
${UPDATED}

<p>"College football sim" means different things to different people. Some want to play the downs. Some want to recruit and never touch a controller. Some want five minutes on a phone. This list sorts the good options by what they are best at. We make one of them, so weigh our view of it accordingly.</p>

<h2>1. EA Sports College Football</h2>
<p><strong>Best for:</strong> playing the games yourself, with the full atmosphere.</p>
<p>The licensed game: real stadiums, uniforms and traditions, on-field football with a controller, and a Dynasty mode for running a program between games. It is a paid game for consoles and PC. If you want to throw the pass yourself, start here.</p>

<h2>2. ${N}</h2>
<p><strong>Best for:</strong> running a program for free, on any device.</p>
<p>A management sim in a web browser. You are the general manager of one of 138 real programs: you recruit a class of prospects each year, work the transfer portal, split your NIL money, set the depth chart and try to keep your job. Games are simulated, and you can watch yours live or call your offense's plays. Each season ends with a draft class that loads into BS Football. It is free and needs no download or account.</p>

<h2>3. Football Coach: College Dynasty</h2>
<p><strong>Best for:</strong> deep desktop management with lots of settings.</p>
<p>A college football management game for Windows and Mac sold on Steam. You play as a coach or a school, with a large play-calling library, league settings and import and export of league data.</p>

<h2>4. Retro Bowl College</h2>
<p><strong>Best for:</strong> quick arcade football on a phone.</p>
<p>New Star Games' pixel-art football game for iPhone, iPad and Android, with 250 college teams. You control the offense on the field and keep the management light. A game takes a few minutes.</p>

<h2>5. NCAA Football 14</h2>
<p><strong>Best for:</strong> nostalgia, if you still have the console.</p>
<p>The 2013 classic for PlayStation 3 and Xbox 360, still loved for its dynasty mode. It predates the playoff, the transfer portal and NIL, and it needs old hardware.</p>

<h2>How to choose</h2>
<table>
  <thead><tr><th>If you want to...</th><th>Play</th></tr></thead>
  <tbody>
    <tr><td>Play the downs with a controller</td><td>EA Sports College Football</td></tr>
    <tr><td>Recruit and manage for free in a browser</td><td>${N}</td></tr>
    <tr><td>Tune every league setting on a desktop</td><td>Football Coach: College Dynasty</td></tr>
    <tr><td>Play for five minutes on a phone</td><td>Retro Bowl College</td></tr>
  </tbody>
</table>

<h2>Frequently Asked Questions</h2>
<h3>What is the best free college football sim?</h3>
<p>For management, ${N} is free with no download: recruiting, the transfer portal, NIL and a full season with a playoff. For quick arcade play on a phone, Retro Bowl College is the popular pick.</p>
<h3>Which college football game has the transfer portal and NIL?</h3>
<p>${N} has both: a ten-day portal window each winter and a yearly NIL budget. EA Sports College Football's Dynasty mode also covers the modern game.</p>
<h3>Is there a college football game where I only manage the team?</h3>
<p>Yes. ${N} and Football Coach: College Dynasty are both management games where the matches are simulated.</p>
`,
  },
  {
    section: 'best',
    slug: 'college-football-games-for-pc',
    title: 'The best college football games for PC, Mac and Chromebook',
    seoTitle: 'Best College Football Games for PC, Mac and Chromebook (2026)',
    metaDescription:
      'College football games you can play on a computer in 2026: what needs a gaming PC, what runs on a Mac, and what runs in a browser tab on anything.',
    keywords: ['college football games for pc', 'college football game mac', 'college football game chromebook', 'college football browser game'],
    schema: 'FAQ',
    internalLinks: [
      { label: 'Best college football sim games', href: '/best/college-football-sim-games' },
      { label: 'A free alternative to EA Sports College Football', href: '/alternatives/ea-sports-college-football' },
      { label: `${N} vs Football Coach: College Dynasty`, href: '/vs/football-coach-college-dynasty' },
      { label: 'Browse all 138 programs', href: '/programs' },
    ],
    content: `
${UPDATED}

<p>For years the answer to "what college football game can I play on my computer?" was short. It is better now. Here are the options, sorted by what kind of computer you have.</p>

<h2>If you have a gaming PC: EA Sports College Football</h2>
<p>EA's licensed game is available for PC as well as PlayStation and Xbox. It is the full on-field game, with Dynasty mode for running a program. It is a paid game and wants real hardware, so check its system requirements before you buy.</p>

<h2>If you have a Windows PC or a Mac: Football Coach: College Dynasty</h2>
<p>A college football management game sold on Steam for Windows and Mac. It is text and tables rather than 3D football, so it does not need a powerful machine. You play as a coach or a school and build a program over many seasons.</p>

<h2>If you have anything with a browser: ${N}</h2>
<p>${N} is a website, not a download. It runs in a browser tab on Windows, Mac, Linux, a Chromebook, a tablet or a phone, and it is free. You take over one of 138 real programs as its general manager, recruit, work the transfer portal, manage NIL money and sim or watch your games.</p>
<p>Because nothing is installed, you can start a league on one computer and, with a free account and cloud saves turned on, carry on from another.</p>

<h2>Side by side</h2>
<table>
  <thead><tr><th>&nbsp;</th><th>Runs on</th><th>Price</th><th>Kind of game</th></tr></thead>
  <tbody>
    <tr><td>EA Sports College Football</td><td>Gaming PC, PlayStation, Xbox</td><td>Paid</td><td>On-field football with a Dynasty mode</td></tr>
    <tr><td>Football Coach: College Dynasty</td><td>Windows, Mac</td><td>Sold on Steam</td><td>Management sim</td></tr>
    <tr><td>${N}</td><td>Any modern browser</td><td>Free</td><td>Management sim with live game viewing</td></tr>
  </tbody>
</table>

<h2>Frequently Asked Questions</h2>
<h3>Is there a college football game for Mac?</h3>
<p>Yes. Football Coach: College Dynasty is sold for Mac on Steam, and ${N} runs in any Mac browser for free.</p>
<h3>Is there a college football game for Chromebook?</h3>
<p>${N} runs in the browser, so it works on a Chromebook with nothing to install.</p>
<h3>What is the best free college football game for PC?</h3>
<p>For running a program, ${N} is free and needs no download. You get recruiting, the transfer portal, NIL money, a 12-game season, a playoff and a draft class at the end of every year.</p>
<h3>Do I need a controller?</h3>
<p>Not for ${N} or Football Coach: College Dynasty. Both are played with a mouse or a touch screen.</p>
`,
  },

  // ─── for ───────────────────────────────────────────────────────────────
  {
    section: 'for',
    slug: 'recruiting-fans',
    title: 'For fans who follow recruiting',
    seoTitle: 'College Football Recruiting Game: Run the Board Yourself',
    metaDescription:
      'Track star ratings, visits, flips and class rankings? Run the board yourself in a free browser sim with about 3,200 prospects a class and a real signing day.',
    keywords: ['college football recruiting game', 'recruiting simulator', 'college football recruiting simulator', 'signing day game'],
    schema: 'FAQ',
    internalLinks: [
      { label: 'How recruiting works', href: '/blog/how-recruiting-works' },
      { label: 'Recruiting star ratings, explained', href: '/glossary/recruiting-star-ratings' },
      { label: 'NIL, explained', href: '/glossary/nil' },
      { label: 'Browse all 138 programs', href: '/programs' },
    ],
    content: `
<h2>Recruiting is the game</h2>
<p>If the part of college football you follow most closely happens on message boards in February, ${N} was built for you. The season matters, but the season is where you find out whether your recruiting worked.</p>

<h2>A real class, every year</h2>
<p>Each season brings a new class of about 3,200 high school prospects, rated from two to five stars with a national rank and a rank at their position. Stars and ranks are scouts' opinions, and sometimes they are wrong. You see a prospect's true range only after you scout him, and you can scout him up to three times to narrow it.</p>

<h2>Six ways to spend your week</h2>
<p>You get about 120 recruiting points a week, more if your head coach and coordinators recruit well. They go on six actions:</p>
<table>
  <thead><tr><th>Action</th><th>Points</th><th>What it does</th></tr></thead>
  <tbody>
    <tr><td>Scout</td><td>8</td><td>Narrows the range on his overall and potential and shows more of what he cares about</td></tr>
    <tr><td>Contact</td><td>3</td><td>Keeps you in the picture. Once a week per prospect.</td></tr>
    <tr><td>Offer</td><td>2</td><td>A scholarship offer. He can only commit where he has one.</td></tr>
    <tr><td>Visit</td><td>15</td><td>Brings him to a home game. A win helps a lot and a loss can hurt.</td></tr>
    <tr><td>Pitch</td><td>7</td><td>Sells one thing: playing time, staying close to home, the program's standing, NIL money, a steady staff or a path to the pros</td></tr>
    <tr><td>NIL offer</td><td>5</td><td>Puts money from your recruits budget on the table</td></tr>
  </tbody>
</table>

<h2>Things you will recognize</h2>
<ul>
  <li><strong>Every prospect wants something different.</strong> Each has six priorities in his own proportions. A pitch lands when he cares about what you are selling and your program is good at it.</li>
  <li><strong>You are not recruiting alone.</strong> Other programs chase the same players with the same points and actions. Your board shows where you stand and which school is ahead.</li>
  <li><strong>Commitments are not signatures.</strong> A rival who has offered can pass you, and then he flips. A commitment marked "At risk" needs your attention.</li>
  <li><strong>Signing day is an event.</strong> Most commitments hold. A few flip on the day. The uncommitted choose from their offers, and every class in the country gets a rank.</li>
  <li><strong>Class rankings reward quality.</strong> A class's best signees count the most, so a small class of top prospects can outrank a big average one.</li>
</ul>

<h2>If you would rather not do all of it</h2>
<p>Auto-recruit is on by default: your staff spends the points you leave unspent, every week. Turn it off to run the whole board yourself, or leave it on and step in only for the prospects you care about.</p>

<h2>Frequently Asked Questions</h2>
<h3>Are the recruits real high school players?</h3>
<p>No. Each class is made by the game. The 138 programs and their starting 2026 rosters are real; the prospects are not.</p>
<h3>Can a prospect decommit?</h3>
<p>Yes. Until signing day another program that has offered him can overtake you and flip him, and you can flip a prospect who committed elsewhere.</p>
<h3>Is there an early signing period?</h3>
<p>No. There is one signing day, in the offseason.</p>
<h3>Does NIL money matter in recruiting?</h3>
<p>For the prospects who care about it, yes. You can make an NIL offer from the recruits share of your yearly NIL budget, and raise it later, but not lower it.</p>
`,
  },
  {
    section: 'for',
    slug: 'nfl-draft-fans',
    title: 'For NFL draft fans: develop the class, then draft it',
    seoTitle: 'College Football Game for NFL Draft Fans: Build the Class',
    metaDescription:
      'Every season of this free college football sim ends with a draft class. Load it into BS Football and draft the players you developed.',
    keywords: ['nfl draft simulator college', 'custom draft class', 'college to pro football game', 'draft class generator'],
    schema: 'FAQ',
    internalLinks: [
      { label: 'Take your players to the pros', href: '/blog/take-your-players-to-the-pros' },
      { label: 'What is a college football GM simulator?', href: '/glossary/college-football-gm-simulator' },
      { label: 'How player ratings work', href: '/blog/how-player-ratings-work' },
      { label: 'Browse all 138 programs', href: '/programs' },
    ],
    content: `
<h2>The draft starts three years earlier</h2>
<p>Draft fans spend spring arguing about players they first heard of in the fall. ${N} lets you start the story where it really starts: with a three-star recruit nobody else wanted, a position coach who made him better each offseason, and a junior year good enough that he leaves early.</p>

<h2>Every season produces a draft class</h2>
<p>When a season ends, the players who are out of eligibility and the underclassmen good enough to leave make up that year's class. The Draft Class page lists the 314 best of them, ordered by draft grade. The first 224 are projected to be drafted and carry a projected round from 1 to 7. The rest read "Undrafted".</p>
<p>Draft grade is mostly a player's overall rating, then his potential, then what he produced that season. Kickers and punters grade low on purpose.</p>

<h2>Then draft them</h2>
<p>The button "Play this draft in BS Football" opens our pro football GM game in a new tab and sends it that class. No download and no account are needed. There you can load the class into a league as its next draft, or pick a team and start a new league that opens at that draft.</p>
<p>The players arrive with the careers they had in your league: their college statistics from your seasons, the awards they won and the school they played for. Ratings are re-scaled for the pro game, so the numbers are lower there, but the order of the class is kept.</p>

<h2>Why it changes how you recruit</h2>
<p>A path to the pros is one of the six things a prospect can care about. Sending players to the draft makes that pitch stronger. And juniors and older players with a high draft grade may leave early, so developing a star has a cost: you might only get him for three seasons.</p>

<h2>Frequently Asked Questions</h2>
<h3>Do I need BS Football to play ${N}?</h3>
<p>No. ${N} is a complete game on its own. Sending a class to BS Football is optional.</p>
<h3>Is BS Football free too?</h3>
<p>Yes. BS Football is a free pro football GM game that also runs in the browser.</p>
<h3>How many players are in a draft class?</h3>
<p>The class lists the 314 best players who left that season. The first 224 are projected as draft picks across seven rounds.</p>
<h3>Can I use the class in another game?</h3>
<p>"Download the file instead" saves the class as a file made for BS Football's draft class import.</p>
`,
  },

  // ─── glossary ──────────────────────────────────────────────────────────
  {
    section: 'glossary',
    slug: 'college-football-gm-simulator',
    title: 'What is a college football GM simulator?',
    seoTitle: 'What Is a College Football GM Simulator? How Program Sims Work',
    metaDescription:
      'A college football GM simulator puts you in charge of a program, not a player: recruiting, the transfer portal, NIL money, staff and the depth chart.',
    keywords: ['college football gm simulator', 'college football general manager game', 'college football management game', 'college football dynasty simulator'],
    schema: 'FAQ',
    internalLinks: [
      { label: 'Best college football sim games', href: '/best/college-football-sim-games' },
      { label: 'Your first season', href: '/blog/your-first-season' },
      { label: 'The transfer portal, explained', href: '/glossary/transfer-portal' },
      { label: 'NIL, explained', href: '/glossary/nil' },
    ],
    content: `
<h2>The definition</h2>
<p>A college football GM simulator is a game where you run a college football program rather than play the games. You make the decisions that happen off the field: who to recruit, who to offer from the transfer portal, how to spend the program's money, who coaches and who starts. The computer simulates the games, and the results tell you how well you built the roster.</p>
<p>The name borrows from pro sports, where a general manager builds the team. Real college programs have started hiring general managers for the same reason: recruiting, transfers and player pay have become a full-time job of their own.</p>

<h2>What you do in one</h2>
<ul>
  <li><strong>Recruit.</strong> Find high school prospects, offer scholarships, host visits and try to hold your commitments until signing day.</li>
  <li><strong>Work the transfer portal.</strong> Replace the players who leave and fill holes with players leaving other programs.</li>
  <li><strong>Manage money.</strong> Decide how much goes to keeping your own players, how much to transfers and how much to recruits.</li>
  <li><strong>Set the depth chart.</strong> Choose who starts and who plays behind them.</li>
  <li><strong>Hire and replace coaches.</strong> Better teachers develop players faster, and better recruiters give you more to work with each week.</li>
  <li><strong>Survive.</strong> Every school has expectations. Fall short for long enough and you are out.</li>
</ul>

<h2>How ${N} does it</h2>
<p>${N} is a college football GM simulator that runs in a web browser. You pick one of 138 programs, each with its real 2026 roster, conference and head coach, and you are its general manager. The season is 12 games in 14 weeks, followed by conference championships, a playoff and bowl games. After the national championship the offseason runs in five steps: departures, the transfer portal, player development, signing day and the new season.</p>
<p>You can sim a week or a whole season in a click, or open your next game to watch it live. It is free, and there is nothing to download.</p>

<h2>How it differs from a console football game</h2>
<p>A console game is about what happens during a play. A GM simulator is about everything else. You will never throw a pass in one, but you will spend three seasons deciding who gets to. Seasons are short, so you see the long-term results of your choices: the class you signed as freshmen, playing as seniors.</p>

<h2>Frequently Asked Questions</h2>
<h3>Is a college football GM simulator the same as dynasty mode?</h3>
<p>It is the management half of one. Dynasty modes in console games combine on-field play with program management. A GM simulator is the management on its own, with the games simulated.</p>
<h3>Do I coach the team in ${N}?</h3>
<p>You are the general manager, not the head coach. You have a head coach, two coordinators and seven position coaches. In a live game you can choose to call your offense's plays.</p>
<h3>How long does a season take?</h3>
<p>As long as you like. You can sim the whole regular season with one button, or play it a week at a time and recruit as you go.</p>
<h3>Is ${N} free?</h3>
<p>Yes. It is free to play in a browser, and you do not need an account to start.</p>
`,
  },
  {
    section: 'glossary',
    slug: 'transfer-portal',
    title: 'The transfer portal, explained',
    seoTitle: 'What Is the Transfer Portal in College Football? Explained',
    metaDescription:
      'What the college football transfer portal is, why players enter it and how programs use it, plus how it works in a free browser college football sim.',
    keywords: ['what is the transfer portal', 'transfer portal explained', 'college football transfer portal', 'transfer portal game'],
    schema: 'FAQ',
    internalLinks: [
      { label: 'How the transfer portal works in the game', href: '/blog/how-the-transfer-portal-works' },
      { label: 'NIL, explained', href: '/glossary/nil' },
      { label: 'What is a college football GM simulator?', href: '/glossary/college-football-gm-simulator' },
      { label: 'Browse all 138 programs', href: '/programs' },
    ],
    content: `
<h2>What it is</h2>
<p>The transfer portal is the system college athletes use to say they want to change schools. The NCAA introduced it in 2018. A player who wants to leave asks his school to enter his name. Once he is in, coaches at other schools are allowed to contact him, and he can pick a new program or, sometimes, go back to the one he left.</p>
<p>In football, players enter during set windows after the season rather than all year round. The exact dates have changed several times since the portal began.</p>

<h2>Why players enter</h2>
<ul>
  <li><strong>Playing time.</strong> A good backup at a big program can often start somewhere else.</li>
  <li><strong>A bigger stage.</strong> A star at a small program may want better competition or more attention.</li>
  <li><strong>A coaching change.</strong> When the coach who recruited a player leaves, many players look around.</li>
  <li><strong>Money.</strong> Since players have been allowed to earn from their name, image and likeness, another school's offer can be a reason to move.</li>
  <li><strong>A fresh start.</strong> Some simply want a new place.</li>
</ul>

<h2>How programs use it</h2>
<p>The portal has changed roster building. A program used to fix a weak position by recruiting a high school player and waiting two or three years. Now it can add someone who has already played college football and can start next season. The cost is that the same door swings the other way: every program loses players it wanted to keep.</p>

<h2>How it works in ${N}</h2>
<p>In ${N} the portal opens every winter, after departures, for ten days. Players enter because they want to play more, want a bigger program, are unhappy or want a fresh start. Most are backups good enough to start somewhere. Some of yours will go, and you cannot talk them out of it.</p>
<p>You see every player in the portal with his real overall rating and potential, the school he is leaving and how much he likes your program. You can have 12 offers open at once. Each player decides on his own day and takes the offer he likes best, so an offer can sit for days and then lose to another school.</p>
<p>Money matters here too. A transfer rated 66 or better costs one and a half times what he would have asked to stay where he was, paid from the portal share of your NIL budget. Players you pay to stay are half as likely to enter the portal in the first place.</p>

<h2>Frequently Asked Questions</h2>
<h3>When did the transfer portal start?</h3>
<p>The NCAA launched it in October 2018.</p>
<h3>Does entering the portal mean a player has to leave?</h3>
<p>In real life, no: entering only makes it possible for other schools to recruit him, though his school is not obliged to keep his place. In ${N}, a player with no offers may return to his old school on the last day if it still has room for him.</p>
<h3>Can I stop my players from entering the portal in ${N}?</h3>
<p>Not directly. Paying a player from your NIL budget makes him half as likely to enter, and playing time matters: most players who enter are backups.</p>
<h3>Does taking a transfer cost me a recruit?</h3>
<p>No. Your open spots are 85 minus your roster minus your committed recruits, so a transfer never takes a recruit's place.</p>
`,
  },
  {
    section: 'glossary',
    slug: 'nil',
    title: 'NIL in college football, explained',
    seoTitle: 'What Is NIL in College Football? Name, Image, Likeness',
    metaDescription:
      'What NIL means in college football, how it changed recruiting and the transfer portal, and how an NIL budget works in a free browser sim.',
    keywords: ['what is nil in college football', 'nil explained', 'name image likeness', 'nil college football game'],
    schema: 'FAQ',
    internalLinks: [
      { label: 'NIL money in the game', href: '/blog/nil-money-explained' },
      { label: 'The transfer portal, explained', href: '/glossary/transfer-portal' },
      { label: 'Recruiting star ratings, explained', href: '/glossary/recruiting-star-ratings' },
      { label: 'For fans who follow recruiting', href: '/for/recruiting-fans' },
    ],
    content: `
<h2>What it stands for</h2>
<p>NIL stands for name, image and likeness. It is shorthand for a college athlete's right to be paid for the use of who he is: endorsements, appearances, autographs, social media posts and the like. For most of college sports history that was against the rules. Since July 2021 it has been allowed.</p>

<h2>Why it matters so much in football</h2>
<p>NIL quickly became more than endorsement deals. Groups of supporters began pooling money to pay players at their school, and what a school could offer became a part of recruiting and of the transfer portal. A program now has three things to pay for at once: keeping the players it has, adding transfers and signing high school recruits. It usually cannot afford everything it wants in all three.</p>
<p>That trade-off is the reason many programs now have a general manager alongside the head coach.</p>

<h2>How NIL works in ${N}</h2>
<p>${N} turns that trade-off into a budget. Each program has a yearly amount of NIL money, from $1M at the least prestigious programs up to $18M at the most. It is split three ways:</p>
<table>
  <thead><tr><th>Share</th><th>Default</th><th>What it pays for</th></tr></thead>
  <tbody>
    <tr><td>Keeping players</td><td>40%</td><td>Each winter every player rated 66 or better asks for money. A player you pay is half as likely to enter the portal.</td></tr>
    <tr><td>Transfer portal</td><td>20%</td><td>The cost of each transfer you bring in</td></tr>
    <tr><td>Recruits</td><td>40%</td><td>NIL offers to high school prospects</td></tr>
  </tbody>
</table>
<p>You can move the split in 5% steps, but only before week 1. After that it is set for the year. Nothing carries over to the next year, and no deal lasts longer than a season.</p>

<h2>What that feels like in play</h2>
<p>A program with $2M cannot outbid one with $15M, so a small school has to win in other ways: playing time, staying close to home and a steady coaching staff are all things prospects care about. A big program has the opposite problem. It has the money, but so do its rivals, and every player it develops will ask for more next winter.</p>

<h2>Frequently Asked Questions</h2>
<h3>When did NIL start?</h3>
<p>College athletes have been allowed to earn NIL money since July 1, 2021.</p>
<h3>Is NIL the same as a salary?</h3>
<p>Not originally. NIL was payment from outside the school for the use of an athlete's name, image and likeness. The rules on what schools themselves may pay have kept changing since.</p>
<h3>Can I negotiate NIL deals in ${N}?</h3>
<p>You choose who gets paid and how much you offer a recruit, but there is no haggling over what a player asks for, and there are no multi-year deals.</p>
<h3>How much NIL money does my program get?</h3>
<p>It depends on prestige: from $1M a year at the bottom to $18M at the top. The NIL Money page in the game shows yours.</p>
`,
  },
  {
    section: 'glossary',
    slug: 'recruiting-star-ratings',
    title: 'Recruiting star ratings, explained',
    seoTitle: 'What Do Recruiting Stars Mean? Two to Five Stars Explained',
    metaDescription:
      'What two, three, four and five stars mean for a college football recruit, how often the ratings are wrong, and how stars work in a free recruiting sim.',
    keywords: ['recruiting star ratings explained', 'what is a five star recruit', 'what do recruiting stars mean', 'blue chip recruit'],
    schema: 'FAQ',
    internalLinks: [
      { label: 'How recruiting works in the game', href: '/blog/how-recruiting-works' },
      { label: 'How player ratings work', href: '/blog/how-player-ratings-work' },
      { label: 'For fans who follow recruiting', href: '/for/recruiting-fans' },
      { label: 'NIL, explained', href: '/glossary/nil' },
    ],
    content: `
<h2>What the stars are</h2>
<p>Recruiting services grade high school football players on a scale that tops out at five stars. The stars are a prediction of how good a player will be in college, made by people who watch a lot of high school football. They are not a measurement.</p>
<ul>
  <li><strong>Five stars:</strong> the handful of players in each class expected to be stars. There are only a few dozen a year.</li>
  <li><strong>Four stars:</strong> the next few hundred. Likely starters at strong programs.</li>
  <li><strong>Three stars:</strong> most of the players who sign with major programs. A wide band, from future stars to career backups.</li>
  <li><strong>Two stars:</strong> players with a lower projection, often headed to smaller programs.</li>
</ul>
<p>Four- and five-star players together are often called blue chips. The share of them on a roster is one of the better simple predictors of which programs can win a national title.</p>

<h2>How often are they wrong?</h2>
<p>Often enough to matter, in both directions. A five-star is much more likely to become a great player than a three-star, but there are far more three-stars, so many of the best players in any season were not highly rated. Ratings are best read as odds, not as a verdict on one player.</p>

<h2>How stars work in ${N}</h2>
<p>Every class in ${N} has about 3,200 prospects rated two to five stars, each with a national rank and a rank at his position. As in real life, the stars and ranks are scouts' opinions and are sometimes wrong.</p>
<p>What you do not see is a prospect's true rating. Unscouted, you only have his stars and rank. Each time you scout him, up to three times, the range shown for his overall and potential narrows and you learn more of what he cares about. That is how you find the three-star who should have been a four, before the programs above you do.</p>
<p>On signing day you see each signee's real overall and potential. A five-star usually arrives rated near 69 and leaves near 75, in a game where about 75 is already the best one percent of players in the country.</p>

<h2>Frequently Asked Questions</h2>
<h3>What is a blue-chip recruit?</h3>
<p>A four- or five-star prospect.</p>
<h3>Are star ratings in ${N} always accurate?</h3>
<p>No, on purpose. Stars are an estimate. Scouting a prospect is how you find out how good he really is.</p>
<h3>Can a small program sign a five-star in ${N}?</h3>
<p>It is hard. A prospect's interest depends on how well your program suits what he cares about, and the biggest programs suit most five-stars well. A smaller program has its best chance with prospects who value playing time or staying close to home.</p>
<h3>Do class rankings just count stars?</h3>
<p>No. A class is scored on who signed, with its best signees counting the most, so a small class of top prospects can outrank a big average one.</p>
`,
  },
];

/** The company pages: in the sitemap and the footer, with no entry above. */
export const COMPANY_PATHS = ['/about', '/contact', '/privacy', '/terms'];

export function getPageBySlug(section: SEOPage['section'], slug: string): SEOPage | undefined {
  return seoPages.find(p => p.section === section && p.slug === slug);
}

const stripTags = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&apos;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();

/** Question and answer pairs from the page's "Frequently Asked Questions" section (an h3 and the paragraphs after it). */
export function extractFaq(html: string): { q: string; a: string }[] {
  const start = html.search(/<h2[^>]*>\s*Frequently Asked Questions/i);
  if (start < 0) return [];
  const faq = html.slice(start).replace(/^<h2[\s\S]*?<\/h2>/i, '');
  const end = faq.search(/<h2/i);
  const body = end >= 0 ? faq.slice(0, end) : faq;
  return body
    .split(/<h3[^>]*>/i)
    .slice(1)
    .map(chunk => {
      const [q, rest = ''] = chunk.split(/<\/h3>/i);
      return { q: stripTags(q), a: stripTags(rest) };
    })
    .filter(x => x.q && x.a);
}
