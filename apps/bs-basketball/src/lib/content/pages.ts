/**
 * BS Hoops programmatic SEO landing pages (/vs, /alternatives, /best, /for,
 * /glossary). Mirrors the structure of BS Football's src/lib/content/pages.ts.
 *
 * Every BS Hoops claim here must be verifiable in the app: about/page.tsx,
 * pricing/page.tsx, lib/content/posts.ts (engine numbers) and
 * lib/feedback/helpSheet.ts (what is and is not in the game). Competitor facts
 * stick to widely known, stable details — no prices or version numbers.
 */

export interface SEOPage {
  section: 'vs' | 'alternatives' | 'for' | 'glossary' | 'best';
  slug: string;
  title: string;
  seoTitle: string;
  metaDescription: string;
  keywords: string[];
  content: string;
  internalLinks: { label: string; href: string }[];
  schema?: 'FAQ' | 'HowTo' | 'Article';
}

export const seoPages: SEOPage[] = [
  // ─── Page 1: vs/basketball-gm ─────────────────────────────────────────
  {
    section: 'vs',
    slug: 'basketball-gm',
    title: 'BS Hoops vs Basketball GM — Honest Comparison',
    seoTitle: 'BS Hoops vs Basketball GM — Honest Comparison (2026)',
    metaDescription:
      'How BS Hoops compares to Basketball GM: live possession-by-possession games, NBA-style cap aprons and exceptions, pick protections, scouting and customization. Both are free in your browser.',
    keywords: [
      'bs hoops vs basketball gm',
      'basketball gm comparison',
      'basketball gm alternative',
      'games like basketball gm',
    ],
    schema: 'FAQ',
    internalLinks: [
      { label: 'Basketball GM Alternative', href: '/alternatives/basketball-gm' },
      { label: 'Best Basketball GM Games', href: '/best/basketball-gm-games' },
      { label: 'What Is a Basketball GM Simulator?', href: '/glossary/basketball-gm-simulator' },
      { label: 'Salary Cap, Tax & Aprons Guide', href: '/blog/salary-cap-aprons-and-exceptions' },
      { label: 'Pick Protections Explained', href: '/glossary/pick-protections' },
    ],
    content: `
<p><em>Last updated October 2026.</em></p>

<h2>TL;DR</h2>
<p>Basketball GM is the game that defined the free browser basketball management genre. It is free, open source, remarkably deep, and backed by a huge, loyal community. BS Hoops is a newer free browser GM game that puts its effort into a live game viewer, a detailed NBA-style cap ladder with aprons and exceptions, protected draft picks, and a modern interface. Both cost nothing to play and run without a download, so the honest answer to "which is better" is: the one that fits how you like to play.</p>

<h2>At-a-Glance Comparison</h2>
<table>
  <thead>
    <tr>
      <th>Feature</th>
      <th>BS Hoops</th>
      <th>Basketball GM</th>
    </tr>
  </thead>
  <tbody>
    <tr><td>Price</td><td>Free (optional Premium)</td><td>Free</td></tr>
    <tr><td>Platform</td><td>Browser, no download</td><td>Browser, no download</td></tr>
    <tr><td>Open source</td><td>No</td><td>Yes</td></tr>
    <tr><td>Interface</td><td>Modern, card-based</td><td>Dense, table-driven</td></tr>
    <tr><td>Watching games</td><td>Live viewer with shot chart, win probability and game flow</td><td>Text play-by-play and box scores</td></tr>
    <tr><td>Salary cap</td><td>Soft cap, luxury tax, first and second aprons, MLE / Bi-Annual / Room exceptions</td><td>Configurable cap and tax settings</td></tr>
    <tr><td>Draft picks in trades</td><td>Top-N protections with roll-over and conveyance rules</td><td>Standard pick trading</td></tr>
    <tr><td>Scouting</td><td>Three levels: quick look, workout, full evaluation</td><td>Ratings-forward</td></tr>
    <tr><td>AI commentary &amp; podcasts</td><td>Yes (Premium)</td><td>No</td></tr>
    <tr><td>Customization &amp; modding</td><td>Custom league settings</td><td>Extensive (God Mode, custom leagues, community files)</td></tr>
  </tbody>
</table>

<h2>Watching the Games</h2>
<p>Basketball GM simulates games quickly and lets you follow along through text play-by-play and detailed box scores. It is efficient, and many longtime players prefer to sim straight through.</p>
<p>BS Hoops simulates every game possession by possession and gives you a live game viewer for your own team: a shot chart that fills in as the game unfolds, a win probability line, and a game-flow view of runs and lead changes. You can also replay recent games from the box score. If you like to watch the moment a trade starts paying off, this is the biggest difference between the two games.</p>

<h2>The Salary Cap</h2>
<p>Basketball GM offers a configurable cap and tax setup that you can tune to taste. BS Hoops leans hard into modern NBA-style cap rules. In 2026-27 the cap is $165.0M, the luxury tax line is about $200.5M, and the first and second aprons sit at about $209.1M and $221.8M. As payroll climbs, the game takes tools away exactly the way a real front office feels it: above the tax the Mid-Level shrinks to the Taxpayer MLE, above the first apron the Bi-Annual disappears and trade matching tightens to 110% plus $250K, and above the second apron there is no Mid-Level at all and trades must match one-for-one. Full and Early Bird rights, the Room Exception, hard-capping from the Non-Tax MLE, dead money and the stretch provision are all modeled. Our <a href="/glossary/nba-salary-cap-aprons">cap aprons explainer</a> walks through each line.</p>

<h2>Trades and Draft Picks</h2>
<p>Both games have AI trade partners that evaluate value. BS Hoops converts every player and pick into a single trade-value number, adjusts it for age, potential and contract, and tilts acceptance by each team's disposition (Rebuilding, Contending, Win Now). It also supports <strong>pick protections</strong>: attach a top-N protection, choose how long it can roll forward, and decide whether it voids or converts to a second-rounder if it never conveys. A trade finder helps you build deals that pass salary matching.</p>

<h2>Draft and Scouting</h2>
<p>BS Hoops hides true potential behind noisy projections. Every draft you get a scouting budget to spend on quick looks, workouts and full evaluations, and a hidden boom/normal/bust development trait means some picks will surprise you either way. There is also a Mock Draft tab that projects every pick using the same logic AI teams use on the clock.</p>

<h2>Customization and Community</h2>
<p>This is where Basketball GM shines. It is open source, supports God Mode, custom leagues and a deep library of community-made files, and its community has refined the game for years. BS Hoops offers custom league settings and multiple leagues with unlimited saves, plus a real-roster league built from the current 2026-27 rosters, but it is more opinionated and has fewer knobs. If modding is the reason you play, Basketball GM is hard to beat.</p>

<h2>Who Should Choose Basketball GM</h2>
<ul>
  <li>You want maximum customization, God Mode and community-made leagues</li>
  <li>You love raw data density and fast, hands-off simming</li>
  <li>You want an open-source project with a long track record</li>
</ul>

<h2>Who Should Choose BS Hoops</h2>
<ul>
  <li>You want to watch your games live with a shot chart and win probability</li>
  <li>You want real NBA-style aprons, exceptions and Bird rights to shape every decision</li>
  <li>You want protected picks and scouting uncertainty on draft night</li>
  <li>You prefer a modern interface and a quick start with no account required</li>
</ul>

<h2>Frequently Asked Questions</h2>
<h3>Is BS Hoops a copy of Basketball GM?</h3>
<p>No. BS Hoops is part of the same genre that Basketball GM helped popularize, but it is built separately with its own engine, cap model, trade-value system and game viewer.</p>

<h3>Are both games really free?</h3>
<p>Yes. Basketball GM is free. BS Hoops is free with banner ads, including the full 82-game season, draft, free agency and trades; an optional Premium plan removes ads and adds AI commentary and podcast credits.</p>

<h3>Can I play with real players?</h3>
<p>In BS Hoops, the <a href="/rosters">Rosters</a> page imports the current 2026-27 rosters with contracts and future pick trades. BS Hoops is a parody and simulation and is not affiliated with the NBA.</p>

<h3>Do I need an account?</h3>
<p>No account is required to play BS Hoops. Signing in lets you sync saves across devices.</p>

<p><strong><a href="/">Play BS Hoops Now — Free in Your Browser</a></strong></p>
`,
  },

  // ─── Page 2: vs/nba-2k-myleague ───────────────────────────────────────
  {
    section: 'vs',
    slug: 'nba-2k-myleague',
    title: 'BS Hoops vs NBA 2K MyLeague — Which GM Mode Fits You?',
    seoTitle: 'BS Hoops vs NBA 2K MyLeague & MyGM — Free Browser Alternative (2026)',
    metaDescription:
      'Compare BS Hoops with NBA 2K MyLeague and MyGM: price, platform, time per season, cap rules, trades and draft. BS Hoops is a free browser basketball GM you can sim in minutes.',
    keywords: [
      'bs hoops vs nba 2k myleague',
      'nba 2k myleague alternative',
      'myleague vs basketball gm',
      'free myGM alternative',
    ],
    schema: 'FAQ',
    internalLinks: [
      { label: 'NBA 2K MyLeague Alternative', href: '/alternatives/nba-2k-myleague' },
      { label: 'Best Basketball GM Games', href: '/best/basketball-gm-games' },
      { label: 'Beginner’s Guide to Your First Season', href: '/blog/first-season-beginners-guide' },
      { label: 'Pricing', href: '/pricing' },
    ],
    content: `
<p><em>Last updated October 2026.</em></p>

<h2>TL;DR</h2>
<p>NBA 2K's MyLeague and MyGM modes are the most visually impressive way to run a basketball franchise. You get the official license, full 3D games you can play yourself, and an enormous number of settings. The cost is real, though: a paid annual console or PC release, big downloads, and seasons that take hours. BS Hoops is a free browser GM game focused on the front office. There is nothing to install, and you can sim a full season in minutes while still watching the games that matter.</p>

<h2>At-a-Glance Comparison</h2>
<table>
  <thead>
    <tr>
      <th>Feature</th>
      <th>BS Hoops</th>
      <th>NBA 2K MyLeague / MyGM</th>
    </tr>
  </thead>
  <tbody>
    <tr><td>Price</td><td>Free (optional Premium)</td><td>Paid annual release</td></tr>
    <tr><td>Platform</td><td>Any modern browser</td><td>Console and PC</td></tr>
    <tr><td>Install</td><td>None</td><td>Large download</td></tr>
    <tr><td>On-court gameplay</td><td>Simulated; live viewer with shot chart and win probability</td><td>Full 3D games you can play</td></tr>
    <tr><td>Time per season</td><td>Minutes when simming</td><td>Hours, more if you play games</td></tr>
    <tr><td>License</td><td>Parody/simulation, not NBA-affiliated</td><td>Official NBA license</td></tr>
    <tr><td>Cap rules</td><td>Tax, two aprons, MLE, Bi-Annual, Room Exception, Bird rights</td><td>Deep, configurable rules</td></tr>
    <tr><td>Focus</td><td>Front office decisions</td><td>Gameplay plus franchise management</td></tr>
  </tbody>
</table>

<h2>Price and Platform</h2>
<p>NBA 2K is a full-price game released every year on consoles and PC. If you already own it and love it, MyLeague is a fantastic mode. If you just want to scratch the GM itch, BS Hoops is free to play in your browser with banner ads, and works on whatever device you have open. An optional Premium subscription removes ads and adds AI commentary, podcast credits, and extra scouting and free-agent intel, and it unlocks <a href="https://bs-football.com">BS Football</a> too.</p>

<h2>Time Per Season</h2>
<p>This is the biggest practical difference. A 2K franchise season, even with simming, involves loading screens, menus and long sim stretches. BS Hoops is built for fast decision loops: sim a week, react to injuries, check the trade market, sim again. The trade deadline lands on day 115 of a 170-day regular season, the top six seeds in each conference make the playoffs and seeds 7-10 go to the play-in, and the offseason runs straight through the draft, re-signings and a 30-day free-agency window. You can finish a full 82-game season, playoffs and offseason over a lunch break or two.</p>

<h2>Depth of the Front Office</h2>
<p>MyLeague has a deserved reputation for depth and customization. BS Hoops matches the parts of that depth that matter most to front-office players and models them precisely:</p>
<ul>
  <li><strong>The cap ladder:</strong> $165.0M cap, ~$200.5M tax, ~$209.1M first apron, ~$221.8M second apron, with tools removed at each line.</li>
  <li><strong>Exceptions:</strong> Non-Tax MLE (hard-caps you at the first apron), Taxpayer MLE, Bi-Annual, Room Exception and veteran minimums.</li>
  <li><strong>Trades:</strong> tiered salary matching, a trade-value model tied to age and contract, AI dispositions, and top-N pick protections.</li>
  <li><strong>Draft:</strong> a 14-team lottery, tiered scouting, a Mock Draft tab and hidden boom/bust development traits.</li>
  <li><strong>Free agency:</strong> bid against AI teams with prices that fall toward 50% of market value by the end of the 30-day window.</li>
</ul>

<h2>Gameplay vs Simulation</h2>
<p>If you want to play the games yourself with a controller, 2K is the obvious pick and BS Hoops does not try to compete there. BS Hoops simulates every possession and lets you shape outcomes through your rotation and Game Plan settings (pace, offensive focus, shot risk, defensive pressure and scheme). Then you watch it play out live with a shot chart, win probability and game flow.</p>

<h2>Who Should Choose NBA 2K MyLeague</h2>
<ul>
  <li>You want to play games on the court, not just manage</li>
  <li>You want the official license with real logos and likenesses</li>
  <li>You already own a console or gaming PC and the latest release</li>
</ul>

<h2>Who Should Choose BS Hoops</h2>
<ul>
  <li>You want the GM experience without buying a game</li>
  <li>You want a full season in minutes, not hours</li>
  <li>You want to play in a browser on any computer, no install</li>
  <li>You care most about the cap, trades and the draft</li>
</ul>

<h2>Frequently Asked Questions</h2>
<h3>Is BS Hoops a free alternative to MyGM?</h3>
<p>Yes. The full season, draft, lottery, free agency, trades, stats and league history are free. Premium is optional.</p>

<h3>Does BS Hoops have real players?</h3>
<p>The <a href="/rosters">Rosters</a> page imports the current 2026-27 rosters, contracts and future pick trades, converted to BS Hoops ratings. BS Hoops is a parody and simulation and is not affiliated with the NBA or any team or player.</p>

<h3>Can I play the games myself in BS Hoops?</h3>
<p>No. Games are simulated possession by possession. You control the rotation and game plan, and you can watch your games live.</p>

<h3>Do I need to download anything?</h3>
<p>No. BS Hoops runs in your browser with no download and no account required.</p>

<p><strong><a href="/">Start a Free BS Hoops League</a></strong></p>
`,
  },

  // ─── Page 3: alternatives/basketball-gm ───────────────────────────────
  {
    section: 'alternatives',
    slug: 'basketball-gm',
    title: 'Basketball GM Alternative — BS Hoops',
    seoTitle: 'Best Basketball GM Alternative — BS Hoops (Free, No Download)',
    metaDescription:
      'Looking for a game like Basketball GM? BS Hoops is a free browser basketball GM with a live game viewer, NBA-style cap aprons and exceptions, pick protections and tiered scouting.',
    keywords: [
      'basketball gm alternative',
      'games like basketball gm',
      'alternative to basketball gm',
      'basketball gm similar games',
    ],
    schema: 'FAQ',
    internalLinks: [
      { label: 'BS Hoops vs Basketball GM', href: '/vs/basketball-gm' },
      { label: 'Best Basketball GM Games', href: '/best/basketball-gm-games' },
      { label: 'Free Basketball Games Online', href: '/best/free-basketball-games-online' },
      { label: 'Rotation & Bench Order Guide', href: '/blog/rotation-bench-order-and-minutes' },
      { label: 'Games Like Hoop Land', href: '/alternatives/hoop-land' },
    ],
    content: `
<p><em>Last updated October 2026.</em></p>

<h2>Why Look for a Basketball GM Alternative?</h2>
<p>Basketball GM is one of the best free sports management games ever made, and plenty of people play it for years. Players usually go looking for something similar not because anything is wrong with it, but because they want a different flavor after hundreds of seasons. The most common reasons we hear:</p>
<ul>
  <li><strong>They want to watch games</strong>, not just read box scores</li>
  <li><strong>They want modern NBA cap rules</strong>, with aprons and exceptions that change what you can do</li>
  <li><strong>They want draft-night uncertainty</strong> from scouting instead of visible ratings</li>
  <li><strong>They want a different look</strong> after years of the same interface</li>
</ul>

<h2>BS Hoops: A Different Take on the Same Genre</h2>
<p>BS Hoops is a free basketball GM game that runs in your browser. Pick one of 30 franchises and run it: build the roster, manage the cap, and live with the results season after season. No download and no account required.</p>

<h3>Games You Can Watch</h3>
<p>Every game is simulated possession by possession. Watch your own games live with a shot chart, win probability and game flow, or replay recent games from the box score. It turns a trade or a rotation change into something you can actually see.</p>

<h3>A Real Cap Ladder</h3>
<p>The 2026-27 cap is $165.0M, with the luxury tax at about $200.5M and aprons at about $209.1M and $221.8M. Using the Non-Tax Mid-Level hard-caps you at the first apron. Crossing the second apron removes the Mid-Level entirely and forces one-for-one salary matching. Bird rights let you keep your own stars over the cap. The <a href="/blog/salary-cap-aprons-and-exceptions">cap guide</a> has every number.</p>

<h3>Protected Picks</h3>
<p>Trade first-rounders with top-N protections, choose how long they roll forward, and decide whether they void or become a second-rounder. A top-3 protection costs only about 9% of a pick's trade value; lottery protection costs about 42%.</p>

<h3>Scouting With Real Uncertainty</h3>
<p>Prospects show a perceived potential with noise. Spend scouting points on quick looks, workouts and full evaluations. Full evaluations can flag a <em>Gem</em> or <em>Bust risk</em>, since about 15% of players carry a hidden bust trait and about 15% a boom trait.</p>

<h3>Rotation That Actually Matters</h3>
<p>Starters are built as two guards, two forwards and a center, and the first five players on your bench form the second unit. Bench slot 6 and below barely play. Set it once and you will feel the difference. See <a href="/blog/rotation-bench-order-and-minutes">how bench order drives minutes</a>.</p>

<h2>Honest Comparison</h2>
<table>
  <thead>
    <tr>
      <th>Feature</th>
      <th>BS Hoops</th>
      <th>Basketball GM</th>
    </tr>
  </thead>
  <tbody>
    <tr><td>Price</td><td>Free (optional Premium)</td><td>Free</td></tr>
    <tr><td>Interface</td><td>Modern, card-based</td><td>Dense, table-driven</td></tr>
    <tr><td>Game viewing</td><td>Live viewer: shot chart, win probability, game flow</td><td>Text play-by-play, box scores</td></tr>
    <tr><td>Cap model</td><td>Tax + two aprons + exception ladder</td><td>Configurable cap and tax</td></tr>
    <tr><td>Pick protections</td><td>Yes</td><td>Standard pick trading</td></tr>
    <tr><td>Customization</td><td>Custom league settings</td><td>Extensive, God Mode</td></tr>
    <tr><td>Open source</td><td>No</td><td>Yes</td></tr>
  </tbody>
</table>

<h2>What Basketball GM Still Does Better</h2>
<p>Being fair matters. Basketball GM is open source, has God Mode and very deep customization, a large library of community-made leagues, and years of refinement from a big community. If you love tinkering with league files or running wild historical what-ifs, keep it installed in a tab. Many players happily run both.</p>

<h2>Your First Hour in BS Hoops</h2>
<ol>
  <li><strong>Pick a team.</strong> Click any team for a generated league, or import real rosters. For a first save, choose a team near or under the $165.0M cap so every tool works.</li>
  <li><strong>Set the rotation.</strong> Put your five best non-starters in bench slots 1-5.</li>
  <li><strong>Sim a week, watch a game.</strong> Open the live viewer and see where your team wins and loses possessions, then tune the Game Plan.</li>
  <li><strong>Check the deadline math.</strong> The deadline is day 115 of 170. Decide buyer or seller before then.</li>
  <li><strong>Plan the offseason.</strong> Re-sign Bird-rights players first, then shop the late days of the 30-day free-agency window, when prices fall toward 50% of market value.</li>
</ol>

<h2>Frequently Asked Questions</h2>
<h3>Is BS Hoops free like Basketball GM?</h3>
<p>Yes. The full game is free with banner ads: 82-game seasons, draft, lottery, free agency, trades, stats and league history. Premium is optional and removes ads.</p>

<h3>Can I start with real rosters?</h3>
<p>Yes. Use <a href="/rosters">Rosters</a> to import the current 2026-27 rosters with contracts and future pick trades, or browse every team on the <a href="/rosters/2026">2026 rosters</a> pages first.</p>

<h3>Will my saves stay in my browser?</h3>
<p>You can play without an account. Sign in if you want to sync saves across devices.</p>

<h3>Is there a football version?</h3>
<p>Yes. The same team makes <a href="https://bs-football.com">BS Football</a>, and a Premium subscription covers both games.</p>

<p><strong><a href="/">Try BS Hoops — Free in Your Browser</a></strong></p>
`,
  },

  // ─── Page 4: alternatives/nba-2k-myleague ─────────────────────────────
  {
    section: 'alternatives',
    slug: 'nba-2k-myleague',
    title: 'NBA 2K MyLeague Alternative — BS Hoops',
    seoTitle: 'Free NBA 2K MyLeague Alternative — BS Hoops Browser Basketball GM',
    metaDescription:
      'Want MyLeague or MyGM without buying a console game? BS Hoops is a free browser basketball GM: real-style cap aprons, trades, draft lottery and live sim games in minutes per season.',
    keywords: [
      'nba 2k myleague alternative',
      'myGM alternative free',
      'free alternative to nba 2k franchise',
      'browser basketball franchise mode',
    ],
    schema: 'FAQ',
    internalLinks: [
      { label: 'BS Hoops vs NBA 2K MyLeague', href: '/vs/nba-2k-myleague' },
      { label: 'Best Basketball GM Games', href: '/best/basketball-gm-games' },
      { label: 'Rebuild or Contend?', href: '/blog/rebuild-or-contend-timeline' },
      { label: '2026 Team Rosters', href: '/rosters/2026' },
    ],
    content: `
<p><em>Last updated October 2026.</em></p>

<h2>Why Look for a MyLeague Alternative?</h2>
<p>MyLeague and MyGM in NBA 2K are deep, polished franchise modes. But plenty of players love the front office far more than the gameplay, and for them the package can feel heavy:</p>
<ul>
  <li><strong>Cost:</strong> a paid release every year, plus the hardware to run it</li>
  <li><strong>Time:</strong> long sims and menus make a full season an evening project</li>
  <li><strong>Access:</strong> you cannot pick it up on a work laptop or a borrowed computer</li>
  <li><strong>Focus:</strong> a franchise mode is one part of a much bigger game</li>
</ul>
<p>If what you really want is to build a roster, work the cap and win trades, a dedicated GM game is a better fit.</p>

<h2>BS Hoops: The Front Office, Nothing Else in the Way</h2>
<p>BS Hoops is a free basketball GM game that runs entirely in your browser. There is no download and no account required. Click a team and the season is waiting.</p>

<h3>Real-Roster Start</h3>
<p>Import the current 2026-27 rosters, contracts and future pick trades from <a href="/rosters">Rosters</a>, converted to BS Hoops ratings. Each franchise has a public page under <a href="/rosters/2026">2026 rosters</a> showing payroll, cap tier, age profile and depth chart, so you can choose your project before you commit. Prefer something fresh? Start a generated 30-team league instead.</p>

<h3>The Cap Feels Like the Real Thing</h3>
<p>The cap is $165.0M in 2026-27 and grows about 7% a year. The tax line sits near $200.5M and the aprons at about $209.1M and $221.8M. Each line takes something away: the full Mid-Level, the Bi-Annual, flexible trade matching. In the real-roster league only four teams start under the cap, and several contenders start above the second apron, which is exactly why every save feels different.</p>

<h3>Trades That Make Sense</h3>
<p>Every asset has a trade value shaped by rating, age, potential and contract. AI teams are labeled by disposition: Win Now teams pay for veterans, while rebuilders discount players 31 and older. Protect your picks, use the trade finder, and watch salary matching rules change as you climb the cap ladder.</p>

<h3>A Draft Worth Watching</h3>
<p>A 14-team lottery where the three worst records each have a 14% chance at #1, tiered scouting with noisy projections, a Mock Draft tab, and hidden boom/bust traits. Then a 30-day free-agency window where prices fall to 50% of market value by the end.</p>

<h3>Watch the Games You Care About</h3>
<p>Every game is simulated possession by possession. Sim through the rest of the league and watch your own games live with a shot chart, win probability and game flow.</p>

<h2>Side-by-Side</h2>
<table>
  <thead>
    <tr>
      <th></th>
      <th>BS Hoops</th>
      <th>NBA 2K MyLeague / MyGM</th>
    </tr>
  </thead>
  <tbody>
    <tr><td>Price</td><td>Free</td><td>Paid annual release</td></tr>
    <tr><td>Where it runs</td><td>Browser</td><td>Console / PC</td></tr>
    <tr><td>Season length</td><td>Minutes when simming</td><td>Hours</td></tr>
    <tr><td>On-court play</td><td>Simulated, watchable live</td><td>Fully playable 3D games</td></tr>
    <tr><td>License</td><td>Parody/simulation</td><td>Official NBA license</td></tr>
  </tbody>
</table>

<h2>What You Give Up</h2>
<p>Be clear-eyed: BS Hoops has no controller gameplay, no 3D presentation, and no official license. If those are why you play 2K, stay with 2K. If you mostly sim anyway, you lose very little and gain a game that is free, instant and built entirely around front-office decisions.</p>

<h2>Three Saves Worth Trying</h2>
<ul>
  <li><strong>The cap-room project.</strong> Only four teams start the real-roster league under the cap: Charlotte, Milwaukee, Brooklyn and Memphis. Use the room plus the Room Exception to rebuild on your terms.</li>
  <li><strong>The second-apron contender.</strong> Take over a team already above $221.8M. No Mid-Level, one-for-one trade matching, and a title window that is closing. Every move has to be surgical.</li>
  <li><strong>The patient rebuild.</strong> Sell veterans at 29-30 before their trade value drops, collect lottery tickets, and lean on the three-season grace period before ownership can fire you. The <a href="/blog/rebuild-or-contend-timeline">rebuild-or-contend guide</a> lays out the timeline.</li>
</ul>

<h2>Frequently Asked Questions</h2>
<h3>Is BS Hoops really free?</h3>
<p>Yes. Free includes the full 82-game season, draft, lottery, free agency, trades, stats, league history, custom league settings and unlimited saves. <a href="/pricing">Premium</a> is optional: no ads, AI commentary on every game, and 5 studio-audio Team Spotlight episodes a month.</p>

<h3>Can I run multiple franchises?</h3>
<p>Yes. Free players get multiple leagues and unlimited saves.</p>

<h3>Is BS Hoops affiliated with the NBA or 2K?</h3>
<p>No. BS Hoops is a parody and simulation, not affiliated with the NBA, 2K, or any team or player.</p>

<h3>Where do I start?</h3>
<p>Read the <a href="/blog/first-season-beginners-guide">first-season guide</a>, then pick a team and sim your first week.</p>

<p><strong><a href="/">Play BS Hoops Free — No Console Needed</a></strong></p>
`,
  },

  // ─── Page 5: best/basketball-gm-games ─────────────────────────────────
  {
    section: 'best',
    slug: 'basketball-gm-games',
    title: 'Best Basketball GM Games in 2026',
    seoTitle: '5 Best Basketball GM Games in 2026 — Free & Paid Options Compared',
    metaDescription:
      'The best basketball GM and management games in 2026, compared honestly: Basketball GM, BS Hoops, NBA 2K MyLeague/MyGM, Hoop Land and Draft Day Sports: Pro Basketball.',
    keywords: [
      'best basketball gm games',
      'best basketball management games',
      'basketball gm games 2026',
      'best nba gm simulator',
    ],
    schema: 'Article',
    internalLinks: [
      { label: 'BS Hoops vs Basketball GM', href: '/vs/basketball-gm' },
      { label: 'BS Hoops vs NBA 2K MyLeague', href: '/vs/nba-2k-myleague' },
      { label: 'Free Basketball Games Online', href: '/best/free-basketball-games-online' },
      { label: 'What Is a Basketball GM Simulator?', href: '/glossary/basketball-gm-simulator' },
      { label: 'BS Hoops vs Hoop Land', href: '/vs/hoop-land' },
      { label: 'Basketball GM Games for Your Phone', href: '/best/basketball-gm-games-mobile' },
    ],
    content: `
<p><em>Last updated October 2026.</em></p>
<p>Basketball GM games range from free browser sims you can play between meetings to deep paid franchise modes on console. We compared five of the most popular options on price, platform, depth and who each one is really for. Yes, we make one of them; we have tried to be fair to the rest.</p>

<h2>1. Basketball GM</h2>
<p><strong>Price:</strong> Free | <strong>Platform:</strong> Browser</p>
<p>The standard-bearer of the genre. Basketball GM is free, open source and astonishingly deep, with God Mode, custom leagues, historical what-ifs and a large community creating league files. The interface is dense and table-driven, and games are followed through text play-by-play and box scores. It has been refined for years and has a huge, loyal player base.</p>
<p><strong>Best for:</strong> Players who want maximum depth and customization at no cost.</p>

<h2>2. BS Hoops</h2>
<p><strong>Price:</strong> Free (optional Premium) | <strong>Platform:</strong> Browser</p>
<p>A modern browser basketball GM focused on a live game viewer and real-style cap rules. Every game is simulated possession by possession; you can watch your own with a shot chart, win probability and game flow. The cap ladder includes the luxury tax, first and second aprons, the Mid-Level, Bi-Annual and Room exceptions, and Bird rights. Trades support pick protections, and the draft uses tiered scouting with hidden boom/bust traits. A real-roster league built from the current 2026-27 rosters is one click away. Premium adds AI commentary on every game and audio podcasts.</p>
<p><strong>Best for:</strong> Players who want to watch games and wrestle with NBA-style aprons in a modern interface.</p>

<h2>3. NBA 2K MyLeague / MyGM</h2>
<p><strong>Price:</strong> Paid annual release | <strong>Platform:</strong> Console, PC</p>
<p>The franchise modes inside NBA 2K combine front-office management with full 3D games you can play yourself, all with the official license. MyLeague offers an enormous number of settings for long-running leagues; MyGM adds a more narrative, role-playing layer. The trade-off is cost, hardware and time per season.</p>
<p><strong>Best for:</strong> Players who want official teams and the option to play games on the court.</p>

<h2>4. Hoop Land</h2>
<p><strong>Price:</strong> Varies by platform | <strong>Platform:</strong> Mobile, PC</p>
<p>A retro-styled 2D basketball game that blends playable arcade-style action with franchise management, including college and pro modes. It has a devoted following for its charm and its sandbox-style long-term leagues. Management depth is lighter than a dedicated sim, but you can actually play the games.</p>
<p><strong>Best for:</strong> Players who want a mix of playable games and franchise mode in a retro package.</p>

<h2>5. Draft Day Sports: Pro Basketball</h2>
<p><strong>Price:</strong> Paid | <strong>Platform:</strong> PC</p>
<p>A traditional text-based pro basketball management sim in the style of classic desktop sports sims. It offers detailed league management, scouting, finances and long-term play, and appeals to players who like the old-school desktop sim experience.</p>
<p><strong>Best for:</strong> PC players who want a classic, text-heavy management sim.</p>

<h2>Quick Comparison</h2>
<table>
  <thead>
    <tr>
      <th>Game</th>
      <th>Price</th>
      <th>Platform</th>
      <th>Watch / play games</th>
      <th>Best for</th>
    </tr>
  </thead>
  <tbody>
    <tr><td>Basketball GM</td><td>Free</td><td>Browser</td><td>Text play-by-play</td><td>Depth, customization</td></tr>
    <tr><td>BS Hoops</td><td>Free*</td><td>Browser</td><td>Live viewer: shot chart, win probability</td><td>Cap realism, modern UI</td></tr>
    <tr><td>NBA 2K MyLeague / MyGM</td><td>Paid</td><td>Console / PC</td><td>Fully playable 3D</td><td>Official license + gameplay</td></tr>
    <tr><td>Hoop Land</td><td>Varies</td><td>Mobile / PC</td><td>Playable 2D</td><td>Retro fun + franchise</td></tr>
    <tr><td>Draft Day Sports: Pro Basketball</td><td>Paid</td><td>PC</td><td>Text sim</td><td>Classic desktop sim</td></tr>
  </tbody>
</table>
<p>*BS Hoops is free with banner ads; Premium is optional.</p>

<h2>How to Choose</h2>
<ul>
  <li><strong>Maximum depth, free:</strong> Basketball GM</li>
  <li><strong>Watchable games and real apron rules, free:</strong> BS Hoops</li>
  <li><strong>Official NBA and controller gameplay:</strong> NBA 2K MyLeague / MyGM</li>
  <li><strong>Retro playable basketball with a franchise mode:</strong> Hoop Land</li>
  <li><strong>Old-school desktop sim:</strong> Draft Day Sports: Pro Basketball</li>
</ul>
<h2>What We Looked For</h2>
<p>We weighed each game on four things: how much it costs to start, how deep the front-office systems go (cap, trades, draft, development), how you experience the games themselves, and how long a season takes. No single game wins every category. Basketball GM is unmatched on customization, 2K on presentation, Hoop Land on playable charm, and Draft Day Sports on classic desktop depth. BS Hoops aims at a specific spot: modern NBA cap rules and a watchable live game viewer, free in a browser tab.</p>
<p>The two browser options cost nothing, so the easiest move is to try both and see which one keeps you up past midnight. New to the genre? Start with our <a href="/blog/first-season-beginners-guide">first-season guide</a>.</p>

<p><strong><a href="/">Try BS Hoops — Free in Your Browser</a></strong></p>
`,
  },

  // ─── Page 6: best/free-basketball-games-online ────────────────────────
  {
    section: 'best',
    slug: 'free-basketball-games-online',
    title: 'Best Free Basketball Games Online (No Download)',
    seoTitle: 'Best Free Basketball Games Online in 2026 — Play in Your Browser',
    metaDescription:
      'Free basketball games you can play online with no download, with a focus on GM and management games: BS Hoops, Basketball GM and quick arcade options for a short break.',
    keywords: [
      'free basketball games online',
      'basketball games no download',
      'free basketball gm game',
      'browser basketball games',
    ],
    schema: 'Article',
    internalLinks: [
      { label: 'Best Basketball GM Games', href: '/best/basketball-gm-games' },
      { label: 'Basketball GM Alternative', href: '/alternatives/basketball-gm' },
      { label: 'Beginner’s Guide to Your First Season', href: '/blog/first-season-beginners-guide' },
      { label: 'About BS Hoops', href: '/about' },
      { label: 'Best NBA Trade Machines', href: '/best/nba-trade-machines' },
    ],
    content: `
<p><em>Last updated October 2026.</em></p>
<p>You do not need a console or a big download to play good basketball games. Your browser can handle full-season franchise sims and quick arcade games alike. This list leans toward management games, because that is where browser games really shine: deep, replayable and easy to pick up for ten minutes at a time.</p>

<h2>1. BS Hoops</h2>
<p><strong>Type:</strong> Basketball GM / franchise sim | <strong>Cost:</strong> Free with ads (optional Premium)</p>
<p>Pick one of 30 franchises and run it: draft, trade, sign free agents and coach the rotation. Every game is simulated possession by possession, and you can watch yours live with a shot chart, win probability and game flow. The cap follows modern NBA-style rules ($165.0M cap, ~$200.5M tax, aprons at ~$209.1M and ~$221.8M), with Bird rights, the Mid-Level and pick protections. Start with a generated league or import the current 2026-27 rosters from <a href="/rosters">Rosters</a>.</p>
<p>The free version includes the full 82-game season, draft and lottery, free agency, trades, all stats, standings and league history, custom league settings, multiple leagues and unlimited saves. No download and no account required.</p>
<p><strong>Best for:</strong> Front-office fans who want to watch their games and work a realistic cap.</p>

<h2>2. Basketball GM</h2>
<p><strong>Type:</strong> Basketball GM / franchise sim | <strong>Cost:</strong> Free</p>
<p>The classic free, open-source basketball management game. It is deep, fast to sim, and endlessly customizable with God Mode and community-made league files. The table-heavy interface rewards players who like numbers, and the community around it is large and active.</p>
<p><strong>Best for:</strong> Players who want deep customization and long-running dynasties.</p>

<h2>3. Arcade Shooting Games</h2>
<p><strong>Type:</strong> Arcade | <strong>Cost:</strong> Free (usually ad-supported)</p>
<p>Browser game portals host many quick basketball games: free-throw shooters, one-on-one arcade matchups and trick-shot puzzles. They are perfect for a two-minute break, but they have no seasons, rosters or long-term decisions. If you enjoy those and want more strategy, a GM game is the natural next step.</p>
<p><strong>Best for:</strong> Short, casual sessions.</p>

<h2>4. Fantasy Basketball</h2>
<p><strong>Type:</strong> Season-long fantasy | <strong>Cost:</strong> Usually free</p>
<p>Not a game you play in one sitting, but fantasy basketball scratches a similar roster-building itch, tied to the real season's box scores. Many fantasy players use a GM sim to keep playing in the offseason. See our page for <a href="/for/fantasy-basketball-players">fantasy basketball players</a>.</p>
<p><strong>Best for:</strong> Players who want stakes tied to the real NBA season.</p>

<h2>Comparison</h2>
<table>
  <thead>
    <tr>
      <th>Game</th>
      <th>Type</th>
      <th>Download?</th>
      <th>Seasons &amp; rosters</th>
      <th>Session length</th>
    </tr>
  </thead>
  <tbody>
    <tr><td>BS Hoops</td><td>GM sim</td><td>No</td><td>Yes, multi-season</td><td>Minutes to hours</td></tr>
    <tr><td>Basketball GM</td><td>GM sim</td><td>No</td><td>Yes, multi-season</td><td>Minutes to hours</td></tr>
    <tr><td>Arcade games</td><td>Arcade</td><td>No</td><td>No</td><td>A few minutes</td></tr>
    <tr><td>Fantasy basketball</td><td>Fantasy</td><td>No</td><td>One real season</td><td>Daily check-ins</td></tr>
  </tbody>
</table>

<h2>Why Browser GM Games Are Worth a Try</h2>
<ul>
  <li><strong>Nothing to install:</strong> open a tab and play on whatever computer you are using.</li>
  <li><strong>Pause anytime:</strong> management sims wait for you, so ten minutes is a real session.</li>
  <li><strong>Huge replay value:</strong> every draft, trade and free-agency window changes the league.</li>
  <li><strong>Free:</strong> both major browser GM games cost nothing to play.</li>
</ul>

<h2>What You Get Free vs Premium in BS Hoops</h2>
<table>
  <thead>
    <tr><th>Free</th><th>Premium (optional)</th></tr>
  </thead>
  <tbody>
    <tr><td>Full 82-game season simulation</td><td>Ad-free experience</td></tr>
    <tr><td>Draft, lottery, free agency, trades</td><td>AI commentary on every game</td></tr>
    <tr><td>All stats, standings, league history</td><td>5 studio-audio Spotlight episodes a month</td></tr>
    <tr><td>Multiple leagues, unlimited saves</td><td>Also unlocks BS Football</td></tr>
  </tbody>
</table>
<p>Details are on the <a href="/pricing">pricing page</a>. The free tier has banner ads; everything that affects how you build a team is included.</p>

<h2>Getting Started in BS Hoops</h2>
<ol>
  <li>Pick a team that is not buried in salary. A team near or under the $165.0M cap can sign, trade and absorb contracts.</li>
  <li>Set your rotation: your five best non-starters belong in bench slots 1-5.</li>
  <li>Sim a week at a time for the first month and watch a couple of games.</li>
  <li>Decide buyer or seller before the deadline on day 115.</li>
</ol>
<p>Our <a href="/blog/first-season-beginners-guide">beginner's guide</a> covers each step. Prefer football? The same team makes <a href="https://bs-football.com">BS Football</a>, also free in your browser.</p>

<p><strong><a href="/">Play BS Hoops — Free, No Download</a></strong></p>
`,
  },

  // ─── Page 7: for/fantasy-basketball-players ───────────────────────────
  {
    section: 'for',
    slug: 'fantasy-basketball-players',
    title: 'A Basketball GM Game for Fantasy Basketball Players',
    seoTitle: 'BS Hoops for Fantasy Basketball Players — Run a Real Front Office',
    metaDescription:
      'Love fantasy basketball? BS Hoops lets you run a whole franchise year-round: draft with scouting, trade with real cap rules, sign free agents and set the rotation. Free in your browser.',
    keywords: [
      'game for fantasy basketball players',
      'fantasy basketball offseason game',
      'basketball gm for fantasy players',
      'dynasty basketball game',
    ],
    schema: 'FAQ',
    internalLinks: [
      { label: 'Rotation & Bench Order Guide', href: '/blog/rotation-bench-order-and-minutes' },
      { label: 'Rebuild or Contend?', href: '/blog/rebuild-or-contend-timeline' },
      { label: 'Best Basketball GM Games', href: '/best/basketball-gm-games' },
      { label: '2026 Team Rosters', href: '/rosters/2026' },
      { label: 'For NBA Trade Machine Fans', href: '/for/nba-trade-machine-fans' },
    ],
    content: `
<h2>Fantasy Basketball, Minus the Waiting</h2>
<p>Fantasy basketball is a grind you love: draft prep, waiver claims, trade negotiations, managing minutes. Then the real season ends and you have months of nothing. BS Hoops gives you the same decisions all year, with something fantasy can never offer: you are the real front office. You control the minutes, the contracts and the cap, and you live with the results across seasons.</p>

<h2>What Fantasy Players Will Recognize</h2>
<h3>Drafting With Imperfect Information</h3>
<p>You already know the feeling of a sleeper hitting or a lottery pick busting. In BS Hoops, prospects show a perceived potential with deliberate noise. You spend scouting points on quick looks, workouts and full evaluations. About 15% of players carry a hidden bust trait and about 15% a boom trait, and only a full evaluation hints at which is which. The Mock Draft tab projects what AI teams will do at every pick.</p>

<h3>Minutes Drive Production</h3>
<p>Fantasy managers obsess over minutes because minutes are stats. In BS Hoops you set them. Starters (two guards, two forwards, a center) play about 32 minutes. The first five players on your bench form the second unit, with the sixth man around 23-24 minutes and slot 5 around 10. Bench slot 6 and below barely play. The <a href="/blog/rotation-bench-order-and-minutes">rotation guide</a> explains the full split.</p>

<h3>Trades Are About Value and Fit</h3>
<p>The AI does not accept trades by mood. Every player and pick has a trade-value number based on rating, age, potential and contract. A cubed rating curve means an 85 is worth more than two 75s, so consolidation trades are hard to win, just like in a dynasty league. Each AI team has a disposition, and Win Now teams pay more for veterans while rebuilders discount players 31 and older.</p>

<h3>Dynasty Thinking</h3>
<p>If you play dynasty or keeper formats, you will feel at home. Players gain about 3.5 OVR a year at 21 and under, plateau from 26 to 28, and decline faster after 31. Trade value peaks at 22-23. The <a href="/blog/rebuild-or-contend-timeline">rebuild-or-contend framework</a> is basically a dynasty strategy guide.</p>

<h2>What Is New Compared to Fantasy</h2>
<ul>
  <li><strong>The salary cap.</strong> A $165.0M cap, a ~$200.5M tax line and two aprons. Over the cap, you sign players with exceptions. Hold Bird rights to keep your own stars.</li>
  <li><strong>Free agency as an auction.</strong> Bid against AI teams during a 30-day window. Asking prices fall to 50% of market value by the end, so the late days hide bargains.</li>
  <li><strong>Game plans.</strong> Set pace, offensive focus, shot risk, defensive pressure and scheme.</li>
  <li><strong>Watching games.</strong> Every game is simulated possession by possession, and you can watch yours live with a shot chart, win probability and game flow.</li>
  <li><strong>Job security.</strong> Ownership judges you against 41 wins. Fall below 20 approval for two straight seasons (after a three-season grace period) and you are out.</li>
</ul>

<h2>Fantasy vs BS Hoops</h2>
<table>
  <thead>
    <tr>
      <th></th>
      <th>Fantasy basketball</th>
      <th>BS Hoops</th>
    </tr>
  </thead>
  <tbody>
    <tr><td>Season</td><td>Tied to the real calendar</td><td>Play anytime, any pace</td></tr>
    <tr><td>Minutes</td><td>Out of your control</td><td>You set the rotation</td></tr>
    <tr><td>Contracts</td><td>Rare (salary-cap leagues only)</td><td>Every player, with real cap rules</td></tr>
    <tr><td>Draft</td><td>Real prospects, public rankings</td><td>Scouting with hidden traits</td></tr>
    <tr><td>Time horizon</td><td>One season (or dynasty)</td><td>As many seasons as you want</td></tr>
  </tbody>
</table>

<h2>Start With Real Players</h2>
<p>Want familiar names? Import the current 2026-27 rosters, contracts and future pick trades from <a href="/rosters">Rosters</a>, or browse each team's payroll, age profile and depth chart on the <a href="/rosters/2026">2026 rosters</a> pages before you pick. BS Hoops is a parody and simulation and is not affiliated with the NBA.</p>

<h2>Frequently Asked Questions</h2>
<h3>Is BS Hoops a fantasy basketball game?</h3>
<p>No. It is a basketball GM simulation. Instead of scoring points from real box scores, you run a simulated franchise and its games are simulated possession by possession.</p>

<h3>Is it free?</h3>
<p>Yes. The full season, draft, free agency, trades, stats and history are free with banner ads. Premium is optional.</p>

<h3>How long does a season take?</h3>
<p>As long as you want. Sim a week at a time or blow through to the playoffs. An 82-game season with playoffs and an offseason can be done in a single sitting.</p>

<h3>Do you have a football version for fantasy football players?</h3>
<p>Yes. <a href="https://bs-football.com">BS Football</a> is made by the same team, and one Premium subscription covers both games.</p>

<p><strong><a href="/">Start Your Franchise — Free</a></strong></p>
`,
  },

  // ─── Page 8: glossary/nba-salary-cap-aprons ───────────────────────────
  {
    section: 'glossary',
    slug: 'nba-salary-cap-aprons',
    title: 'NBA Salary Cap Aprons Explained (First Apron, Second Apron, Tax, MLE, Bird Rights)',
    seoTitle: 'NBA Salary Cap Aprons Explained — First & Second Apron, Tax, MLE, Bird Rights',
    metaDescription:
      'What the NBA first and second aprons, luxury tax, Mid-Level Exception and Bird rights are, and how BS Hoops models each one with exact 2026-27 numbers.',
    keywords: [
      'nba salary cap aprons explained',
      'first apron second apron',
      'mid-level exception explained',
      'bird rights explained',
      'nba luxury tax explained',
    ],
    schema: 'FAQ',
    internalLinks: [
      { label: 'Salary Cap, Tax & Aprons Guide', href: '/blog/salary-cap-aprons-and-exceptions' },
      { label: 'Rebuild or Contend?', href: '/blog/rebuild-or-contend-timeline' },
      { label: 'What Is a Basketball GM Simulator?', href: '/glossary/basketball-gm-simulator' },
      { label: 'BS Hoops vs Basketball GM', href: '/vs/basketball-gm' },
      { label: 'Pick Protections Explained', href: '/glossary/pick-protections' },
    ],
    content: `
<h2>The Short Version</h2>
<p>The NBA uses a <strong>soft cap</strong>. Teams can go over the salary cap, and most good ones do. What changes as payroll rises is which team-building tools are still available. The luxury tax adds a bill. The <strong>first apron</strong> and <strong>second apron</strong> are higher payroll lines that take tools away, such as the full Mid-Level Exception and flexible trade salary matching. Bird rights are the main way a team can stay over the cap and still keep its own stars.</p>
<p>BS Hoops models this whole ladder. Every number below is what the game uses for the 2026-27 season.</p>

<h2>The Ladder in BS Hoops (2026-27)</h2>
<table>
  <thead>
    <tr><th>Line</th><th>Amount</th><th>What changes above it</th></tr>
  </thead>
  <tbody>
    <tr><td>Salary cap</td><td>$165.0M</td><td>No cap-room signings; you need an exception.</td></tr>
    <tr><td>Luxury tax</td><td>~$200.5M (cap × 1.215)</td><td>Tax bill; the Mid-Level shrinks to the ~$6.1M Taxpayer MLE.</td></tr>
    <tr><td>First apron</td><td>~$209.1M (cap × 1.267)</td><td>No Bi-Annual; trade matching drops to 110% + $250K.</td></tr>
    <tr><td>Second apron</td><td>~$221.8M (cap × 1.344)</td><td>No Mid-Level at all; trades must match one-for-one.</td></tr>
  </tbody>
</table>
<p>Every line scales with the cap, which grows about 7% a year (to roughly $176.6M in 2027-28). A payroll that is a first-apron problem today can be merely a tax problem next season.</p>

<h2>Salary Cap</h2>
<p>Below the cap, the difference between payroll and the cap is <strong>cap room</strong>, and a team can sign any free agent whose first-year salary fits. After using its room, a team still gets the <strong>Room Exception</strong>, about 5.33% of the cap (roughly $8.8M), for one more signing.</p>

<h2>Luxury Tax</h2>
<p>The tax is charged on payroll above the tax line, and it is incremental. In BS Hoops you pay $1.50 per dollar on the first $5M over, $1.75 on the next $5M, $2.50 on the next, $3.25 on the next, and $3.75 per dollar beyond $20M over. Being $4M over costs $6M; being $25M over costs about $63.8M.</p>

<h2>First Apron</h2>
<p>The first apron is where teams start losing flexibility. Above it in BS Hoops, the Bi-Annual Exception is unavailable and trade salary matching tightens from the tiered rule (up to 200% + $250K, outgoing + $7.5M, or 125% + $250K depending on size) to 110% + $250K. Using the Non-Tax Mid-Level or the Bi-Annual <strong>hard-caps</strong> a team at the first apron for the rest of the season.</p>

<h2>Second Apron</h2>
<p>The second apron is the strictest line. Above it, a team cannot use any Mid-Level Exception and must match salaries one-for-one in trades. It cannot take back a dollar more than it sends. In the BS Hoops real-roster league, several contenders start above it, which is why they struggle to add at the deadline.</p>

<h2>Mid-Level Exception (MLE)</h2>
<p>The MLE lets an over-the-cap team sign a free agent without cap room. BS Hoops has two versions:</p>
<ul>
  <li><strong>Non-Tax MLE</strong> (~9.4% of cap, about $15.5M): over the cap but under the tax line. Using it hard-caps you at the first apron.</li>
  <li><strong>Taxpayer MLE</strong> (~3.68% of cap, about $6.1M): between the tax line and the second apron. It does not hard-cap.</li>
</ul>
<p>The <strong>Bi-Annual Exception</strong> (~3.32% of cap, about $5.5M) is available only below the first apron. Veteran minimums are always available and never use up an exception. The game picks the cheapest channel that covers a salary, so a minimum deal never burns your MLE.</p>

<h2>Bird Rights</h2>
<p>Bird rights let a team re-sign its own free agents over the cap. In BS Hoops, <strong>full Bird rights</strong> allow a re-signing for any amount up to the player's max, for up to five years with raises of up to 8% a season. <strong>Early Bird</strong> caps the starting salary at 175% of the previous salary or 10% of the cap, whichever is higher. Players also give a small loyalty discount, about four percentage points of market value, to the team holding their Bird rights. Over the cap, the best you can offer someone else's free agent is usually a Mid-Level, so re-signing is almost always cheaper than replacing.</p>

<h2>Max Contracts</h2>
<p>Max first-year salary depends on years of service: 25% of the cap for 0-6 years ($41.25M), 30% for 7-9 years ($49.5M) and 35% for 10+ years ($57.75M).</p>

<h2>Dead Money and the Stretch</h2>
<p>Waived players' guaranteed money stays on the books and counts against the cap, tax and aprons. The stretch option spreads it over twice the remaining years plus one, so a $20M expiring deal becomes about $6.7M a year for three seasons, a way to duck under an apron now at the cost of later flexibility.</p>

<h2>Frequently Asked Questions</h2>
<h3>What is the difference between the first and second apron?</h3>
<p>Both are payroll lines above the tax. Above the first apron you lose the Bi-Annual and trade matching tightens to 110% + $250K. Above the second apron you also lose every Mid-Level and must match salaries one-for-one.</p>

<h3>Does using the Mid-Level hard-cap a team?</h3>
<p>The Non-Tax MLE does. In BS Hoops it hard-caps you at the first apron for the rest of the season. The Taxpayer MLE does not.</p>

<h3>Do AI teams follow the same rules?</h3>
<p>Yes. AI front offices in BS Hoops are bound by exactly the same cap, apron and exception rules as you.</p>

<h3>Where can I learn cap strategy?</h3>
<p>Read the <a href="/blog/salary-cap-aprons-and-exceptions">salary cap, tax and aprons guide</a>, then <a href="/">start a league</a> and try it yourself.</p>

<p><strong><a href="/">Run a Front Office in BS Hoops — Free</a></strong></p>
`,
  },

  // ─── Page 9: glossary/basketball-gm-simulator ─────────────────────────
  {
    section: 'glossary',
    slug: 'basketball-gm-simulator',
    title: 'What Is a Basketball GM Simulator?',
    seoTitle: 'What Is a Basketball GM Simulator? — How Basketball Management Games Work',
    metaDescription:
      'A basketball GM simulator puts you in charge of a franchise: draft, trades, free agency, salary cap and rotation, while the games are simulated. Here is how they work and where to play free.',
    keywords: [
      'basketball gm simulator',
      'what is a basketball gm game',
      'basketball management simulator',
      'basketball franchise simulator',
    ],
    schema: 'Article',
    internalLinks: [
      { label: 'Best Basketball GM Games', href: '/best/basketball-gm-games' },
      { label: 'NBA Salary Cap Aprons Explained', href: '/glossary/nba-salary-cap-aprons' },
      { label: 'Beginner’s Guide to Your First Season', href: '/blog/first-season-beginners-guide' },
      { label: 'Free Basketball Games Online', href: '/best/free-basketball-games-online' },
      { label: 'What Is Dynasty Mode?', href: '/glossary/dynasty-mode' },
    ],
    content: `
<h2>Definition</h2>
<p>A <strong>basketball GM simulator</strong> is a sports management game where you play as a team's general manager rather than as the players. You make front-office decisions (drafting, trading, signing free agents, managing the salary cap and setting the rotation) while a simulation engine plays out the games. The fun comes from building a roster, watching how it performs, and adjusting over many seasons.</p>

<h2>How a Basketball GM Sim Works</h2>
<p>Most basketball GM simulators share the same core loop:</p>
<ol>
  <li><strong>Pick a franchise.</strong> Choose a team in a fictional or real-roster league.</li>
  <li><strong>Set the rotation.</strong> Decide who starts and who comes off the bench.</li>
  <li><strong>Simulate games.</strong> The engine plays games using player ratings and your settings.</li>
  <li><strong>Make moves.</strong> Trade, sign and release players during the season.</li>
  <li><strong>Run the offseason.</strong> Players age, the draft happens, contracts expire and free agency opens.</li>
  <li><strong>Repeat.</strong> Build a dynasty, or tear it down and start again.</li>
</ol>

<h2>The Main Systems</h2>
<h3>Player Ratings</h3>
<p>Each player has ratings for skills like shooting, finishing, passing, defense and athleticism, rolled into an overall rating (OVR) and a potential rating (POT). Ratings change over time, usually rising for young players and falling for veterans.</p>

<h3>The Simulation Engine</h3>
<p>Engines range from quick statistical models to possession-by-possession simulation. BS Hoops simulates every possession, and the Game Plan (pace, offensive focus, shot risk, defensive pressure, scheme) changes the math on every trip down the floor.</p>

<h3>The Salary Cap</h3>
<p>Realistic sims model a cap that limits spending. BS Hoops uses an NBA-style soft cap with a luxury tax and two aprons, plus Mid-Level, Bi-Annual and Room exceptions and Bird rights. See the <a href="/glossary/nba-salary-cap-aprons">aprons explainer</a>.</p>

<h3>Draft and Scouting</h3>
<p>Drafting young players is the cheapest way to build long-term value. Good sims add uncertainty so you can miss on picks. BS Hoops uses a 14-team lottery, tiered scouting, and hidden boom/normal/bust development traits.</p>

<h3>Trades and Free Agency</h3>
<p>AI teams evaluate trades and compete for free agents. The best sims give AI front offices a consistent value model and the same rules you follow.</p>

<h2>Types of Basketball GM Games</h2>
<table>
  <thead>
    <tr><th>Type</th><th>Examples</th><th>What it is like</th></tr>
  </thead>
  <tbody>
    <tr><td>Browser GM sims</td><td>BS Hoops, Basketball GM</td><td>Free, no download, fast seasons</td></tr>
    <tr><td>Console franchise modes</td><td>NBA 2K MyLeague / MyGM</td><td>Paid, 3D gameplay plus management</td></tr>
    <tr><td>Desktop text sims</td><td>Draft Day Sports: Pro Basketball</td><td>Paid, classic and data-heavy</td></tr>
    <tr><td>Hybrid arcade + franchise</td><td>Hoop Land</td><td>Playable 2D games with a franchise mode</td></tr>
  </tbody>
</table>
<p>For a ranked look at each, see the <a href="/best/basketball-gm-games">best basketball GM games</a>.</p>

<h2>How BS Hoops Approaches It</h2>
<p>BS Hoops is a free basketball GM simulator that runs in your browser. Pick one of 30 franchises and:</p>
<ul>
  <li><strong>Draft</strong>: scout prospects, ride the lottery and trade picks on draft night.</li>
  <li><strong>Trade</strong>: build deals with salary matching, pick protections and a trade finder.</li>
  <li><strong>Sign free agents</strong>: bid against AI teams using Bird rights and cap exceptions.</li>
  <li><strong>Coach the rotation</strong>: set starters and bench order, and watch minutes follow.</li>
  <li><strong>Watch games live</strong>: a shot chart, win probability and game flow for your games.</li>
  <li><strong>Build a legacy</strong>: awards, playoff runs, franchise history and owner approval.</li>
</ul>
<p>A season runs 82 games over 170 days with a trade deadline on day 115, a play-in for seeds 7-10, and an offseason of draft, re-signings and a 30-day free-agency window. You can start a generated league or import the current 2026-27 rosters from <a href="/rosters">Rosters</a>. No download and no account required.</p>

<h2>Why People Love GM Sims</h2>
<ul>
  <li><strong>Strategy over reflexes.</strong> Success comes from decisions, not button timing.</li>
  <li><strong>Long-term stories.</strong> Draft a teenager and watch him become an MVP, or regret a trade for a decade.</li>
  <li><strong>Play at your pace.</strong> Pause anytime; ten minutes is a real session.</li>
  <li><strong>Endless replay value.</strong> Every league diverges after a single season.</li>
</ul>

<h2>Common GM Sim Terms</h2>
<ul>
  <li><strong>OVR / POT:</strong> a player's current overall rating and his projected ceiling.</li>
  <li><strong>Soft cap:</strong> a cap teams can exceed using exceptions and Bird rights.</li>
  <li><strong>Apron:</strong> a payroll line above the tax where team-building tools are removed.</li>
  <li><strong>Pick protection:</strong> a condition that lets the original team keep a traded pick if it lands high.</li>
  <li><strong>Play-in:</strong> the mini-tournament for seeds 7-10 that decides the last playoff spots.</li>
  <li><strong>Rotation:</strong> the starters and the bench players who actually get minutes.</li>
</ul>

<p>Same idea, different sport: <a href="https://bs-football.com">BS Football</a> is a free football GM simulator from the same team.</p>

<p><strong><a href="/">Try BS Hoops — A Free Basketball GM Simulator</a></strong></p>
`,
  },
  // ─── Page 10: vs/hoop-land ────────────────────────────────────────────
  {
    section: 'vs',
    slug: 'hoop-land',
    title: 'BS Hoops vs Hoop Land: Play the Games or Run the Front Office?',
    seoTitle: 'BS Hoops vs Hoop Land: Which Game Fits You? (2026)',
    metaDescription:
      'Hoop Land is a retro 2D basketball game you play with your thumbs. BS Hoops is a free browser GM game you play with your head. Compare gameplay, franchise depth, cap rules and platforms.',
    keywords: [
      'bs hoops vs hoop land',
      'hoop land alternative',
      'hoop land franchise mode',
      'games like hoop land',
    ],
    schema: 'FAQ',
    internalLinks: [
      { label: 'Games Like Hoop Land', href: '/alternatives/hoop-land' },
      { label: 'Best Basketball GM Games', href: '/best/basketball-gm-games' },
      { label: 'Basketball GM Games for Your Phone', href: '/best/basketball-gm-games-mobile' },
      { label: 'Beginner’s Guide to Your First Season', href: '/blog/first-season-beginners-guide' },
    ],
    content: `
<p><em>Last updated December 2026.</em></p>

<h2>TL;DR</h2>
<p>Hoop Land and BS Hoops are both basketball games with a franchise at the center, but they ask for different things. Hoop Land is a retro-styled 2D game where you play the games yourself and manage a team between them. BS Hoops is a general manager game: every game is simulated, and your job is the roster, the salary cap, trades and the draft. If you want to hit the shots, pick Hoop Land. If you want to decide who takes them and what they are paid, pick BS Hoops.</p>

<h2>At-a-Glance Comparison</h2>
<table>
  <thead>
    <tr>
      <th>Feature</th>
      <th>BS Hoops</th>
      <th>Hoop Land</th>
    </tr>
  </thead>
  <tbody>
    <tr><td>What you do</td><td>Run the front office</td><td>Play the games, manage in between</td></tr>
    <tr><td>Games</td><td>Simulated possession by possession; watch live with a shot chart and win probability</td><td>Playable 2D, arcade-style</td></tr>
    <tr><td>Platform</td><td>Any modern browser, on a computer or phone</td><td>Mobile and PC</td></tr>
    <tr><td>Install</td><td>None</td><td>App or game download</td></tr>
    <tr><td>Look</td><td>Modern, card-based</td><td>Retro 2D</td></tr>
    <tr><td>College mode</td><td>No</td><td>Yes, alongside the pro mode</td></tr>
    <tr><td>Salary cap</td><td>Soft cap, luxury tax, two aprons, exceptions and Bird rights</td><td>Lighter management layer</td></tr>
    <tr><td>Starting point</td><td>The real 2026-27 season by default, or a fictional league</td><td>Its own college and pro leagues</td></tr>
  </tbody>
</table>

<h2>What Hoop Land Does Best</h2>
<p>Hoop Land is fun to play. The on-court action is quick and readable, the retro presentation has real charm, and the franchise side comes with both a college and a pro mode. If the best part of a basketball game for you is controlling a player in the fourth quarter, nothing on this page replaces that.</p>

<h2>What BS Hoops Does Best</h2>
<p>BS Hoops puts all of its depth into the decisions a general manager makes. A new league starts from the real 2026-27 season, with real rosters, contracts and records, picked up at the season's current point. From there you work inside a cap ladder modeled on the modern NBA: a $165M soft cap, a luxury tax line, and first and second aprons that take tools away as payroll climbs. Trades must match salary, first-round picks can carry protections, the draft hides potential behind scouting, and free agency is a 30-day market where AI teams bid against you.</p>
<p>You still get to watch. Every game is simulated possession by possession, and your own games open in a live viewer with a shot chart, a win probability line and game flow.</p>

<h2>The Key Difference: Hands vs Head</h2>
<p>In Hoop Land a good player can carry a mediocre roster by playing well. In BS Hoops there is no controller. Games are decided before you watch them, from your roster, your rotation and your Game Plan (pace, offensive focus, shot selection, defense, pressure and how hard you ride your starters). You cannot sub, call a timeout or draw up a play during a game. That sounds limiting until you notice what it does: every win traces back to a decision you made in the front office.</p>

<h2>Who Should Choose Hoop Land</h2>
<ul>
  <li>You want to play the games yourself</li>
  <li>You like retro presentation and quick sessions</li>
  <li>You want a college mode as well as a pro one</li>
</ul>

<h2>Who Should Choose BS Hoops</h2>
<ul>
  <li>You care most about trades, the cap and the draft</li>
  <li>You want to start from real current rosters and try to do better than the real front office</li>
  <li>You want a free game that runs in a browser tab with nothing to install</li>
  <li>You would rather watch your team than control it</li>
</ul>

<h2>Frequently Asked Questions</h2>
<h3>Is there a game like Hoop Land with more GM depth?</h3>
<p>That is the gap BS Hoops aims at. It drops playable games and spends everything on the front office: salary matching in trades, pick protections, cap exceptions, Bird rights, scouting and job security.</p>

<h3>Can I play BS Hoops on my phone?</h3>
<p>Yes. It runs in your phone's browser with a phone layout: the menu opens from a button at the top left and the sim buttons sit in a bar at the bottom of the screen. Sign in and turn on Cloud Saves to move a league between your phone and your computer.</p>

<h3>Does BS Hoops let me control players during a game?</h3>
<p>No. Games are simulated. You set the starters, the bench order and the Game Plan beforehand, then watch or sim.</p>

<h3>Is BS Hoops free?</h3>
<p>Yes. The whole game is free with banner ads, and you do not need an account to start. An optional Premium subscription removes the ads and adds extras such as more scouting points.</p>

<p><strong><a href="/">Start a Free BS Hoops League</a></strong></p>
`,
  },

  // ─── Page 11: alternatives/hoop-land ──────────────────────────────────
  {
    section: 'alternatives',
    slug: 'hoop-land',
    title: 'Games Like Hoop Land: 4 Basketball Games to Play Next',
    seoTitle: '4 Games Like Hoop Land in 2026 (Free and Paid)',
    metaDescription:
      'Finished a Hoop Land franchise and want something new? Four basketball games to try next, from free browser GM sims to console franchise modes, with what each one does well.',
    keywords: [
      'games like hoop land',
      'hoop land alternatives',
      'basketball franchise games',
      'basketball gm games like hoop land',
    ],
    schema: 'FAQ',
    internalLinks: [
      { label: 'BS Hoops vs Hoop Land', href: '/vs/hoop-land' },
      { label: 'Best Basketball GM Games', href: '/best/basketball-gm-games' },
      { label: 'What Is Dynasty Mode?', href: '/glossary/dynasty-mode' },
      { label: 'Free Basketball Games Online', href: '/best/free-basketball-games-online' },
    ],
    content: `
<p><em>Last updated December 2026.</em></p>
<p>Hoop Land mixes playable retro basketball with franchise management. Most people who go looking for something similar loved one half of that mix more than the other. If the franchise half is what kept you playing (the drafts, the trades, watching a roster grow old), these four games go deeper on it. We make one of them and have tried to be fair to the rest.</p>

<h2>1. BS Hoops</h2>
<p><strong>Platform:</strong> Browser, on a computer or phone | <strong>Price:</strong> Free (optional Premium)</p>
<p>A general manager game with no playable games at all. You start from the real 2026-27 season or a fictional league, then run the roster under NBA-style cap rules: a soft cap, a luxury tax, two aprons, exceptions and Bird rights. Trades need matching salary and can include protected first-round picks. Every game is simulated possession by possession, and you can watch yours live with a shot chart and win probability.</p>
<p><strong>Closest to Hoop Land for:</strong> long-running franchises where the draft and player aging matter.</p>

<h2>2. Basketball GM</h2>
<p><strong>Platform:</strong> Browser | <strong>Price:</strong> Free</p>
<p>The free, open-source sim that defined the browser basketball management genre. It is extremely deep and customizable, with God Mode, custom leagues and a large community sharing league files. Games are followed through text play-by-play and box scores, and the interface is dense and table-driven.</p>
<p><strong>Closest to Hoop Land for:</strong> sandbox play and decades-long leagues.</p>

<h2>3. NBA 2K MyLeague / MyGM</h2>
<p><strong>Platform:</strong> Console and PC | <strong>Price:</strong> Paid annual release</p>
<p>The franchise modes inside NBA 2K are the only option here where you can still play the games yourself, in full 3D and with the official license. The cost is a paid game, the hardware to run it and a lot more time per season.</p>
<p><strong>Closest to Hoop Land for:</strong> playing the games and managing the team in one package.</p>

<h2>4. Draft Day Sports: Pro Basketball</h2>
<p><strong>Platform:</strong> PC | <strong>Price:</strong> Paid</p>
<p>A traditional text-based pro basketball management sim in the style of classic desktop sports sims, with detailed league management, scouting and finances.</p>
<p><strong>Closest to Hoop Land for:</strong> players who want the management side at its most detailed and do not mind a text-heavy screen.</p>

<h2>Quick Comparison</h2>
<table>
  <thead>
    <tr>
      <th>Game</th>
      <th>Platform</th>
      <th>Play the games?</th>
      <th>Best for</th>
    </tr>
  </thead>
  <tbody>
    <tr><td>BS Hoops</td><td>Browser</td><td>No, watch live</td><td>Cap rules, trades, real rosters</td></tr>
    <tr><td>Basketball GM</td><td>Browser</td><td>No, text play-by-play</td><td>Depth and customization</td></tr>
    <tr><td>NBA 2K MyLeague / MyGM</td><td>Console / PC</td><td>Yes, 3D</td><td>Official license and gameplay</td></tr>
    <tr><td>Draft Day Sports: Pro Basketball</td><td>PC</td><td>No, text sim</td><td>Classic desktop management</td></tr>
  </tbody>
</table>

<h2>How to Choose</h2>
<ul>
  <li><strong>You want to keep playing the games:</strong> NBA 2K MyLeague or MyGM, or stay with Hoop Land.</li>
  <li><strong>You want a free GM game with real current rosters and games you can watch:</strong> BS Hoops.</li>
  <li><strong>You want the deepest free sandbox:</strong> Basketball GM.</li>
  <li><strong>You want a classic desktop sim:</strong> Draft Day Sports: Pro Basketball.</li>
</ul>

<h2>Frequently Asked Questions</h2>
<h3>Is there a free game like Hoop Land?</h3>
<p>BS Hoops and Basketball GM are both free and run in a browser. Neither has playable games. Both put all of their depth into the management side instead.</p>

<h3>Which of these can I play on a phone?</h3>
<p>BS Hoops and Basketball GM run in a phone's browser. BS Hoops has a phone layout with the sim buttons in a bar at the bottom of the screen. The NBA 2K franchise modes and Draft Day Sports are console and PC games.</p>

<h3>Does BS Hoops have a college mode like Hoop Land?</h3>
<p>No. BS Hoops is a pro league only. Prospects arrive through a two-round draft after a lottery, and you scout them before you pick.</p>

<p><strong><a href="/">Try BS Hoops, Free in Your Browser</a></strong></p>
`,
  },

  // ─── Page 12: for/nba-trade-machine-fans ──────────────────────────────
  {
    section: 'for',
    slug: 'nba-trade-machine-fans',
    title: 'A Basketball GM Game for NBA Trade Machine Fans',
    seoTitle: 'NBA Trade Machine Game: Make the Trade, Then Play It Out',
    metaDescription:
      'If you spend hours building fake NBA trades, BS Hoops lets you make the deal and then live with it: real 2026-27 rosters, salary matching under the aprons, AI front offices and a full season to play.',
    keywords: [
      'nba trade machine game',
      'nba trade simulator game',
      'trade machine with ai gm',
      'basketball gm trades',
    ],
    schema: 'FAQ',
    internalLinks: [
      { label: 'NBA Trade Machine', href: '/trade-machine' },
      { label: 'Best NBA Trade Machines', href: '/best/nba-trade-machines' },
      { label: 'Pick Protections Explained', href: '/glossary/pick-protections' },
      { label: 'Trade Value & Pick Protections Guide', href: '/blog/trade-value-and-pick-protections' },
    ],
    content: `
<p><em>Last updated December 2026.</em></p>

<h2>From Fake Trades to Real Consequences</h2>
<p>A trade machine answers one question: does this deal work? It is a great question, and it is also where the fun stops. You never find out whether the trade was any good. BS Hoops starts where the trade machine ends. Make the deal, then play the season and see what it did to your rotation, your cap sheet and your record.</p>

<h2>Start With the Public Trade Machine</h2>
<p>The <a href="/trade-machine">BS Hoops NBA trade machine</a> is free and needs no account. Pick any two teams, click the players and draft picks each side sends (up to eight per side), and it runs two checks:</p>
<ul>
  <li><strong>Salary matching.</strong> A team over the cap can only take back a limited amount of salary for what it sends out, less once it is over the first apron, and nothing extra over the second apron.</li>
  <li><strong>Would they say yes?</strong> Each AI front office weighs what it gets against what it gives, adjusted for whether it is rebuilding or contending, its positional needs and its cap situation.</li>
</ul>
<p>It uses the real 2026-27 rosters, contracts and traded draft picks, from the same weekly-updated roster file a new league starts from. There is a page for every team, such as the <a href="/trade-machine/lal">Lakers trade machine</a>, listing its top trade assets, expiring contracts and the picks it owns. When a deal is legal and the other team accepts, "Play this trade" starts the real season as your team with the trade already made.</p>

<h2>What Changes When You Run the Team</h2>
<p>Inside a league the trade market keeps moving, and you are one of 30 front offices in it.</p>
<ul>
  <li><strong>AI teams call you.</strong> Offers arrive during the regular season until the deadline. You can accept, counter or decline, and an offer expires after six days.</li>
  <li><strong>The Trade Finder does the searching.</strong> Pick one of your players and it lists deals other teams would accept, which you can load and adjust.</li>
  <li><strong>The Trading Block invites bids.</strong> Put players on the block, say what you want back, and ask the league for proposals.</li>
  <li><strong>Picks can be protected.</strong> First-round picks can carry top-1 through top-5, top-10 or lottery protection, with roll-over years. See <a href="/glossary/pick-protections">how pick protections work</a>.</li>
  <li><strong>There is a deadline.</strong> By default it falls on day 115 of the regular season. After it you can browse the trade page but not make a deal until the offseason.</li>
  <li><strong>Every completed trade gets a letter grade,</strong> and a rumor feed tracks deals around the league.</li>
</ul>

<h2>Trade Machine vs Running the Team</h2>
<table>
  <thead>
    <tr>
      <th></th>
      <th>A trade machine</th>
      <th>A BS Hoops league</th>
    </tr>
  </thead>
  <tbody>
    <tr><td>Does the trade work?</td><td>Yes</td><td>Yes, same salary rules</td></tr>
    <tr><td>Would the other team accept?</td><td>Rarely answered</td><td>Yes, and they counter</td></tr>
    <tr><td>What happens next?</td><td>Nothing</td><td>You play the season with the new roster</td></tr>
    <tr><td>Other teams</td><td>Stand still</td><td>Make their own trades and offers</td></tr>
    <tr><td>Cap consequences</td><td>A warning message</td><td>Aprons limit your next move</td></tr>
  </tbody>
</table>

<h2>What the Game Does Not Do</h2>
<p>Trades in BS Hoops are between two teams. There are no three-team trades, no cash in deals, no trade exceptions, no sign-and-trades, no pick swaps and no no-trade clauses. If your favorite fake trade needs one of those, the trade machine will not build it either.</p>

<h2>Frequently Asked Questions</h2>
<h3>Is the trade machine free?</h3>
<p>Yes. The public trade machine and the full game are free in your browser, with no account required.</p>

<h3>Are the contracts and picks real?</h3>
<p>Yes. They come from the real 2026-27 rosters, contracts and future pick trades, refreshed weekly during the season. BS Hoops is a parody and simulation and is not affiliated with the NBA.</p>

<h3>How does the AI decide whether to accept?</h3>
<p>Every player and pick is converted to a trade-value number based on rating, age, potential and contract, and each team tilts that by its direction. Rebuilding teams discount older players, and win-now teams pay more for proven ones. The <a href="/blog/trade-value-and-pick-protections">trade value guide</a> has the numbers.</p>

<h3>Can I trade during the offseason?</h3>
<p>Yes. Trading reopens in the offseason, including during the draft, the re-signing window and free agency.</p>

<p><strong><a href="/trade-machine">Open the NBA Trade Machine</a></strong></p>
`,
  },

  // ─── Page 13: glossary/dynasty-mode ───────────────────────────────────
  {
    section: 'glossary',
    slug: 'dynasty-mode',
    title: 'What Is Dynasty Mode in Basketball Games?',
    seoTitle: 'What Is Dynasty Mode in Basketball Games? Explained',
    metaDescription:
      'Dynasty mode means running one basketball team across many seasons: drafting, developing players, managing the cap and keeping your job. How it works, and how BS Hoops handles it.',
    keywords: [
      'what is dynasty mode',
      'basketball dynasty mode',
      'basketball gm dynasty',
      'multi-season basketball sim',
    ],
    schema: 'FAQ',
    internalLinks: [
      { label: 'What Is a Basketball GM Simulator?', href: '/glossary/basketball-gm-simulator' },
      { label: 'Rebuild or Contend?', href: '/blog/rebuild-or-contend-timeline' },
      { label: 'Player Development & Aging', href: '/blog/player-development-and-aging' },
      { label: 'Owner Approval & Job Security', href: '/blog/owner-objectives-approval-and-job-security' },
    ],
    content: `
<p><em>Last updated December 2026.</em></p>

<h2>Definition</h2>
<p><strong>Dynasty mode</strong> is a way of playing a sports game in which you control one team across many seasons instead of one. Players age, rookies arrive, contracts expire and your decisions carry forward. The name comes from the goal: build a team that wins for a decade, not a month.</p>

<h2>How Dynasty Mode Works</h2>
<p>A dynasty is a loop that repeats every season:</p>
<ol>
  <li><strong>Regular season.</strong> Play or simulate the schedule while managing the rotation, injuries and trades.</li>
  <li><strong>Playoffs.</strong> The best teams play for the title.</li>
  <li><strong>Draft.</strong> A new class of young players enters the league.</li>
  <li><strong>Re-signing and free agency.</strong> Contracts expire and players change teams.</li>
  <li><strong>Development.</strong> Young players improve, older players decline, and the next season starts with a different league.</li>
</ol>
<p>The last step is the one that separates a dynasty from a single season. A 21-year-old you drafted becomes a star, a 33-year-old on a big contract becomes a problem, and the roster you planned three years ago finally arrives or falls apart.</p>

<h2>Dynasty Mode vs a Single Season</h2>
<table>
  <thead>
    <tr>
      <th></th>
      <th>Single season</th>
      <th>Dynasty</th>
    </tr>
  </thead>
  <tbody>
    <tr><td>Time horizon</td><td>One year</td><td>As many years as you keep playing</td></tr>
    <tr><td>Draft picks</td><td>Barely matter</td><td>Your main source of cheap talent</td></tr>
    <tr><td>Contracts</td><td>This year's salary</td><td>Every future year counts</td></tr>
    <tr><td>Aging</td><td>Ignored</td><td>Shapes every trade</td></tr>
    <tr><td>Losing</td><td>A bad result</td><td>Sometimes the plan</td></tr>
  </tbody>
</table>

<h2>Dynasty Play in BS Hoops</h2>
<p>BS Hoops has no separate dynasty mode because every league is one. When the Finals end you enter the offseason, run the draft, re-sign your players, work free agency and start the next season in the same league. These are the systems that carry over:</p>
<ul>
  <li><strong>Development and aging.</strong> Ratings change each offseason. Young players grow toward their potential and older ones decline. Your Player Development Coach affects growth for players under 25.</li>
  <li><strong>A cap that grows.</strong> The soft cap is $165M in 2026 and grows 7% a year by default, so a contract that looks heavy today is lighter in three years.</li>
  <li><strong>Future picks.</strong> Both rounds of the next three drafts can be traded, and first-rounders can carry <a href="/glossary/pick-protections">protections</a>.</li>
  <li><strong>Job security.</strong> The owner's approval moves once a year on wins, playoff results and objectives. Two straight seasons of very low approval can get you fired, though never in your first three seasons with a team. If it happens, you can pick a new GM job in the same league.</li>
  <li><strong>History.</strong> The History page keeps past champions, awards, stat leaders and retired players, so the league remembers what you built.</li>
  <li><strong>Expansion.</strong> In the offseason you can add up to two new teams, to a maximum of 32.</li>
</ul>
<p>League Rules in Settings let you change the pace of a dynasty: cap growth, progression, aging and retirement age are all adjustable.</p>

<h2>Common Dynasty Strategies</h2>
<ul>
  <li><strong>Build through the draft.</strong> Rookie contracts are the cheapest way to hold good players. First-round picks sign for four years.</li>
  <li><strong>Sell a year early.</strong> A veteran's trade value falls faster than his play does. See the <a href="/blog/rebuild-or-contend-timeline">rebuild-or-contend timeline</a>.</li>
  <li><strong>Keep the cap sheet clean.</strong> Long deals for aging players are the usual way a contender turns into a team stuck above the aprons.</li>
  <li><strong>Pick a window.</strong> Line up your best players' primes and spend your picks when the window opens, not before.</li>
</ul>

<h2>How to Start Your First Dynasty</h2>
<ol>
  <li>Open <a href="/">BS Hoops</a> and choose the real 2026-27 season or a fictional league.</li>
  <li>Pick a team. A young roster with its own draft picks is the most forgiving start.</li>
  <li>Set your starters and bench order, then sim a week at a time.</li>
  <li>Decide before the trade deadline whether this season is for winning or for collecting assets.</li>
  <li>Play the offseason in order: draft, re-sign, free agency. Then start year two.</li>
</ol>

<h2>Frequently Asked Questions</h2>
<h3>How long does a dynasty last?</h3>
<p>As long as you keep playing. Each offseason rolls into a new season in the same league, and you can run several leagues side by side.</p>

<h3>Can I get fired in a dynasty?</h3>
<p>In BS Hoops, yes. Very low owner approval for two straight seasons can cost you the job, but not during your first three seasons with a team. A young rebuilding team that misses the playoffs takes a smaller approval hit than an old one.</p>

<h3>Is dynasty play good for beginners?</h3>
<p>Yes. Mistakes are part of it, and you get a new draft and a new free-agent class every year to fix them. The <a href="/blog/first-season-beginners-guide">first-season guide</a> covers the basics.</p>

<h3>Do I lose my dynasty if I close the browser?</h3>
<p>No. The game saves automatically in your browser after every action. Clearing your browser data deletes local leagues, so sign in and turn on Cloud Saves if you want a backup or want to play on another device.</p>

<p><strong><a href="/">Start a Dynasty in BS Hoops, Free</a></strong></p>
`,
  },

  // ─── Page 14: glossary/pick-protections ───────────────────────────────
  {
    section: 'glossary',
    slug: 'pick-protections',
    title: 'NBA Draft Pick Protections Explained (Top-10 Protected, Lottery Protected, Conveying)',
    seoTitle: 'NBA Pick Protections Explained: Top-10 and Lottery Protected',
    metaDescription:
      'What "top-10 protected" and "lottery protected" mean, what happens when a protected pick does not convey, and how protections change a pick\'s trade value. With examples from BS Hoops.',
    keywords: [
      'top 10 protected pick meaning',
      'lottery protected pick',
      'nba pick protections explained',
      'what does protected pick mean',
      'pick conveys meaning',
    ],
    schema: 'FAQ',
    internalLinks: [
      { label: 'Trade Value & Pick Protections Guide', href: '/blog/trade-value-and-pick-protections' },
      { label: 'NBA Trade Machine', href: '/trade-machine' },
      { label: 'Draft Lottery & Scouting Guide', href: '/blog/draft-lottery-and-scouting' },
      { label: 'NBA Salary Cap Aprons Explained', href: '/glossary/nba-salary-cap-aprons' },
    ],
    content: `
<p><em>Last updated December 2026.</em></p>

<h2>The Short Version</h2>
<p>A <strong>protected pick</strong> is a traded draft pick with a condition attached. If the pick lands inside the protected range, the team that traded it keeps it, and the team that was owed the pick has to wait. "Top-10 protected" means the original team keeps the pick if it falls anywhere from 1 to 10. Protections exist so a team can trade a future first-round pick without risking a disaster if its season goes badly.</p>

<h2>How a Protected Pick Works</h2>
<p>Say Team A trades its 2027 first-round pick to Team B, top-10 protected.</p>
<ul>
  <li>If Team A's pick lands at 11 or later, the pick <strong>conveys</strong>: Team B gets it and the debt is paid.</li>
  <li>If it lands in the top 10, Team A keeps it. The obligation usually <strong>rolls over</strong> to the next year's first-round pick, often with the same or a lighter protection.</li>
  <li>If the pick still has not conveyed when the roll-over years run out, the deal says what happens: the obligation can <strong>convert</strong> to a second-round pick, or it can simply <strong>expire</strong>.</li>
</ul>

<h2>The Terms You Will See</h2>
<ul>
  <li><strong>Top-N protected:</strong> the original team keeps the pick if it lands at N or better. Top-3, top-5 and top-10 are the common ones.</li>
  <li><strong>Lottery protected:</strong> the original team keeps the pick if it lands in the lottery, which is the 14 picks that belong to the teams that missed the playoffs. In practice it means the pick only changes hands if the original team makes the playoffs.</li>
  <li><strong>Unprotected:</strong> no conditions. The pick goes to the new team wherever it lands.</li>
  <li><strong>Conveys:</strong> the pick actually changes hands.</li>
  <li><strong>Rolls over:</strong> a pick that stayed protected this year becomes an obligation on next year's pick.</li>
</ul>

<h2>Why Teams Use Protections</h2>
<p>A future first-round pick is hard to price because nobody knows how good the team will be. Without protection, a team that trades its pick and then loses its star to injury can hand a rival the first overall selection. A protection puts a ceiling on that risk for the seller. The buyer pays for it in a different way: the pick it is getting is worth less, and it may arrive a year or two late.</p>

<h2>Pick Protections in BS Hoops</h2>
<p>BS Hoops models protections on first-round picks. When you add a first-rounder to a trade, a protection dropdown offers Unprotected, Top-1 through Top-5 protected, Top-10 protected and Lottery protected. You also choose how many extra years the obligation can roll over and what happens if it never conveys: it becomes a second-round pick or it expires. A pick that lands inside its protection stays with the original team and rolls to the next year. Both rounds of the next three drafts can be traded, but only first-rounders can be protected.</p>
<p>A protection lowers what the AI thinks the pick is worth. The multiplier is 1 minus (N / 30) x 0.9, and it never goes below 0.4:</p>
<table>
  <thead>
    <tr><th>Protection</th><th>Share of the pick's value kept</th></tr>
  </thead>
  <tbody>
    <tr><td>Unprotected</td><td>100%</td></tr>
    <tr><td>Top-1</td><td>97%</td></tr>
    <tr><td>Top-3</td><td>91%</td></tr>
    <tr><td>Top-5</td><td>85%</td></tr>
    <tr><td>Top-10</td><td>70%</td></tr>
    <tr><td>Lottery (top-14)</td><td>58%</td></tr>
  </tbody>
</table>
<p>The lesson is the same one real front offices learn. A light protection is cheap insurance: top-3 protection costs about 9% of the pick's value and removes the worst case. Lottery protection takes away more than 40% of the value, so a trade partner will ask for a lot more to accept it.</p>

<h2>When to Protect a Pick</h2>
<ul>
  <li><strong>You are selling your own pick and are not sure how good you will be:</strong> protect it top-3 or top-5.</li>
  <li><strong>You are a contender trading a pick you expect to land in the 20s:</strong> protection costs you value and buys you very little. Leave it unprotected.</li>
  <li><strong>You are buying a pick:</strong> a lottery-protected first from a bad team may not convey for years. Price it that way.</li>
</ul>
<p>You can try any of this for free in the <a href="/trade-machine">NBA trade machine</a>, or read the full <a href="/blog/trade-value-and-pick-protections">trade value guide</a>.</p>

<h2>Frequently Asked Questions</h2>
<h3>What does top-10 protected mean?</h3>
<p>The team that traded the pick keeps it if it lands anywhere from 1 to 10. The other team only receives the pick if it falls at 11 or later.</p>

<h3>What happens if a protected pick does not convey?</h3>
<p>It usually rolls over to the following year. If it is still protected when the agreed years run out, it converts to a lesser pick, often a second-rounder, or the obligation ends, depending on the terms of the trade.</p>

<h3>What does lottery protected mean?</h3>
<p>The original team keeps the pick if it lands in the top 14, the picks that belong to teams that missed the playoffs.</p>

<h3>Can second-round picks be protected in BS Hoops?</h3>
<p>No. Second-round picks can be traded, but protections apply to first-round picks only.</p>

<h3>Does BS Hoops have pick swaps?</h3>
<p>No. Pick swaps are not in the game.</p>

<p><strong><a href="/trade-machine">Build a Trade With Protected Picks</a></strong></p>
`,
  },

  // ─── Page 15: glossary/play-in-tournament ─────────────────────────────
  {
    section: 'glossary',
    slug: 'play-in-tournament',
    title: 'NBA Play-In Tournament Explained: Format, Seeds 7-10 and How It Works',
    seoTitle: 'NBA Play-In Tournament Explained: Format, Seeding and Rules',
    metaDescription:
      'How the NBA play-in tournament works: which seeds are in it, who hosts each game, how the 7 and 8 seeds are decided, and what it means for the playoff race. With live play-in odds for all 30 teams.',
    keywords: [
      'nba play-in tournament explained',
      'how does the nba play-in work',
      'play-in tournament format',
      'nba play-in rules',
      'nba play-in odds',
    ],
    schema: 'FAQ',
    internalLinks: [
      { label: 'NBA Playoff & Play-In Odds', href: '/predictions' },
      { label: 'What Is a Basketball GM Simulator?', href: '/glossary/basketball-gm-simulator' },
      { label: 'Rebuild or Contend?', href: '/blog/rebuild-or-contend-timeline' },
      { label: '2026 Team Rosters', href: '/rosters/2026' },
    ],
    content: `
<p><em>Last updated December 2026.</em></p>

<h2>The Short Version</h2>
<p>The <strong>NBA play-in tournament</strong> decides the last two playoff spots in each conference. The top six teams in a conference qualify for the playoffs directly. The teams that finish 7th through 10th play a short set of single games, and two of those four teams come out as the 7 and 8 seeds. The current format has been used since the 2020-21 season.</p>

<h2>The Format, Game by Game</h2>
<p>Each conference plays three games:</p>
<ol>
  <li><strong>7 vs 8.</strong> The 7th-place team hosts the 8th-place team. The winner is the 7 seed.</li>
  <li><strong>9 vs 10.</strong> The 9th-place team hosts the 10th-place team. The loser's season is over.</li>
  <li><strong>The last spot.</strong> The loser of the 7 vs 8 game hosts the winner of the 9 vs 10 game. The winner is the 8 seed, and the loser is out.</li>
</ol>

<h2>What Each Seed Needs</h2>
<table>
  <thead>
    <tr><th>Finish</th><th>Path to the playoffs</th></tr>
  </thead>
  <tbody>
    <tr><td>1st to 6th</td><td>Already in. No play-in games.</td></tr>
    <tr><td>7th or 8th</td><td>Win one game, with two chances to do it.</td></tr>
    <tr><td>9th or 10th</td><td>Win two games in a row, the second one on the road.</td></tr>
    <tr><td>11th or lower</td><td>Out. These teams go to the draft lottery.</td></tr>
  </tbody>
</table>
<p>The winners then enter the first round as the 7 and 8 seeds, against the 2 and 1 seeds. Every playoff round after that is a best-of-seven series.</p>

<h2>Why It Changes the Standings Race</h2>
<p>The play-in creates two lines in each conference instead of one. Finishing sixth instead of seventh is the difference between a guaranteed series and a single game that can end your season. Finishing tenth instead of eleventh is the difference between a chance and the lottery. For a front office, that turns a 38-win season into a real decision at the trade deadline: push for the play-in, or sell and improve your draft position.</p>

<h2>The Play-In in BS Hoops</h2>
<p>BS Hoops uses the same structure. After the 82-game season the top six in each conference are in, seeds 7 through 10 play the play-in, and every round after that is best-of-seven. The Playoffs page draws the bracket and shows your team's path to the Finals. The lottery covers the 14 teams that do not make the playoffs.</p>
<p>The play-in also shows up in our <a href="/predictions">NBA playoff odds</a>, which simulate the rest of the real season 10,000 times each week. Each team gets three separate numbers:</p>
<ul>
  <li><strong>Top 6:</strong> the chance of finishing sixth or better and skipping the play-in.</li>
  <li><strong>Play-In:</strong> the chance of finishing 7th through 10th.</li>
  <li><strong>Playoffs:</strong> the chance of reaching the first round either way, by finishing top six or by winning through the play-in.</li>
</ul>
<p>Every team has its own odds page, for example the <a href="/predictions/lal">Lakers playoff chances</a>.</p>

<h2>Frequently Asked Questions</h2>
<h3>Which teams are in the NBA play-in tournament?</h3>
<p>The teams that finish 7th, 8th, 9th and 10th in each conference, so eight teams in all.</p>

<h3>How many play-in teams make the playoffs?</h3>
<p>Two from each conference. They become the 7 and 8 seeds.</p>

<h3>Who has home court in the play-in?</h3>
<p>The better seed hosts each game: 7 hosts 8, 9 hosts 10, and the loser of the 7 vs 8 game hosts the final game.</p>

<h3>Are play-in games part of the playoffs?</h3>
<p>No. The NBA treats the play-in as its own stage between the regular season and the playoffs. A team has not made the playoffs until it wins its way out of the play-in.</p>

<h3>Can the 10th-place team make the playoffs?</h3>
<p>Yes, by winning two road games in a row: first against the 9th-place team, then against the loser of the 7 vs 8 game.</p>

<p><strong><a href="/predictions">See This Week's Play-In and Playoff Odds</a></strong></p>
`,
  },

  // ─── Page 16: best/nba-trade-machines ─────────────────────────────────
  {
    section: 'best',
    slug: 'nba-trade-machines',
    title: 'Best NBA Trade Machines in 2026',
    seoTitle: 'Best NBA Trade Machines in 2026: Free Tools Compared',
    metaDescription:
      'The best free NBA trade machines compared: which ones check salary matching, which let other fans vote on your deal, and which one lets you play the season with the trade made.',
    keywords: [
      'best nba trade machine',
      'nba trade machine',
      'nba trade simulator',
      'nba trade checker',
      'free nba trade machine',
    ],
    schema: 'FAQ',
    internalLinks: [
      { label: 'NBA Trade Machine', href: '/trade-machine' },
      { label: 'For NBA Trade Machine Fans', href: '/for/nba-trade-machine-fans' },
      { label: 'Pick Protections Explained', href: '/glossary/pick-protections' },
      { label: 'NBA Salary Cap Aprons Explained', href: '/glossary/nba-salary-cap-aprons' },
    ],
    content: `
<p><em>Last updated December 2026.</em></p>
<p>An NBA trade machine lets you build a trade between teams and tells you whether the league's salary rules would allow it. They are all free, and they are good at different things: some are built for a quick legality check, some for sharing a trade idea with other fans, and one for finding out what the trade would actually do. We make one of the four below and have tried to be fair to the others.</p>

<h2>1. BS Hoops NBA Trade Machine</h2>
<p>The <a href="/trade-machine">BS Hoops trade machine</a> uses real 2026-27 rosters, contracts and traded draft picks, refreshed weekly during the season. You build a deal between any two teams and it checks salary matching under the first and second aprons. Then it does something most trade machines do not: each AI front office says whether it would accept, based on the value it gets, its direction (rebuilding or contending), its positional needs and its cap position. If the deal is legal and accepted, you can start the real season as your team with the trade already made and play it out in the full game. Every team has its own page with trade assets, expiring contracts and picks.</p>
<p><strong>Best for:</strong> finding out whether the other team would say yes, and what happens after.</p>
<p><strong>Limits:</strong> two teams per trade. No three-team deals, cash, trade exceptions, sign-and-trades or pick swaps.</p>

<h2>2. ESPN NBA Trade Machine</h2>
<p>The tool most fans mean when they say "trade machine". You pick the teams, move players between them, and it tells you whether the trade works under the league's salary rules. It is the familiar reference point for trade talk, and plenty of the trade ideas you see passed around online are screenshots of it.</p>
<p><strong>Best for:</strong> a quick check of whether the salaries work.</p>

<h2>3. Fanspo</h2>
<p>A fan community site built around trade ideas and mock drafts. Its trade machine lets you include draft picks, and the point of the site is what comes next: you post your trade and other fans react to it.</p>
<p><strong>Best for:</strong> sharing a trade idea and getting other fans' opinions.</p>

<h2>4. RealGM Trade Checker</h2>
<p>A long-running trade tool on RealGM, a site known for its forums and transaction coverage. It checks whether a proposed deal satisfies the salary rules, and it has been a staple of message-board trade threads for years.</p>
<p><strong>Best for:</strong> forum regulars who want a checked trade to post in a thread.</p>

<h2>Quick Comparison</h2>
<table>
  <thead>
    <tr>
      <th>Tool</th>
      <th>Best known for</th>
      <th>Tells you if the other team accepts</th>
      <th>Play the season with the trade</th>
    </tr>
  </thead>
  <tbody>
    <tr><td>BS Hoops</td><td>AI front office verdicts</td><td>Yes</td><td>Yes</td></tr>
    <tr><td>ESPN Trade Machine</td><td>The standard legality check</td><td>No</td><td>No</td></tr>
    <tr><td>Fanspo</td><td>Sharing trades with other fans</td><td>No, other fans weigh in</td><td>No</td></tr>
    <tr><td>RealGM Trade Checker</td><td>Forum trade threads</td><td>No</td><td>No</td></tr>
  </tbody>
</table>

<h2>What a Trade Machine Checks</h2>
<p>The core rule is salary matching. A team under the salary cap can absorb salary up to its cap room. A team over the cap can only take back a limited amount more than it sends out, and the limit tightens as payroll climbs: in the BS Hoops machine a team over the first apron can take back about 110% of the salary it sends, and a team over the second apron cannot take back more than it sends. Our <a href="/glossary/nba-salary-cap-aprons">aprons explainer</a> covers each line.</p>
<p>What most trade machines do not check is whether the trade is any good. That takes a model of what players and picks are worth, including <a href="/glossary/pick-protections">pick protections</a>, age and contract length.</p>

<h2>How to Choose</h2>
<ul>
  <li><strong>You want to know if the salaries work:</strong> any of the four.</li>
  <li><strong>You want other fans to judge your trade:</strong> Fanspo.</li>
  <li><strong>You want to know if the other front office would accept, and to play the season afterward:</strong> BS Hoops.</li>
</ul>

<h2>Frequently Asked Questions</h2>
<h3>What is the best free NBA trade machine?</h3>
<p>It depends on what you want from it. For a legality check, the ESPN Trade Machine is the standard. For feedback from other fans, Fanspo. For an answer on whether the other team would accept and a way to play out the result, the BS Hoops trade machine.</p>

<h3>Do trade machines include draft picks?</h3>
<p>Some do. The BS Hoops trade machine includes each team's real future picks, and first-round picks can be traded with protections inside the game.</p>

<h3>Why does my trade fail?</h3>
<p>Almost always because the salaries do not match. A team over the cap cannot take back much more salary than it sends out, and teams over the aprons have even less room. Add or remove a contract until the totals are close.</p>

<h3>Can I use a trade machine in the offseason?</h3>
<p>Yes. The BS Hoops trade machine works year-round with the current roster file, and trading inside a league reopens every offseason.</p>

<p><strong><a href="/trade-machine">Try the BS Hoops NBA Trade Machine</a></strong></p>
`,
  },

  // ─── Page 17: best/basketball-gm-games-mobile ─────────────────────────
  {
    section: 'best',
    slug: 'basketball-gm-games-mobile',
    title: 'Best Basketball GM Games for Your Phone (2026)',
    seoTitle: 'Best Basketball GM Games for iPhone & Android in 2026',
    metaDescription:
      'Basketball GM games you can play on a phone, compared: browser games that need no install, a retro app with playable games, and what to expect from each on a small screen.',
    keywords: [
      'basketball gm games mobile',
      'basketball gm iphone',
      'basketball gm android',
      'best basketball manager game for phone',
      'nba gm game mobile',
    ],
    schema: 'FAQ',
    internalLinks: [
      { label: 'Best Basketball GM Games', href: '/best/basketball-gm-games' },
      { label: 'BS Hoops vs Hoop Land', href: '/vs/hoop-land' },
      { label: 'Free Basketball Games Online', href: '/best/free-basketball-games-online' },
      { label: 'Beginner’s Guide to Your First Season', href: '/blog/first-season-beginners-guide' },
    ],
    content: `
<p><em>Last updated December 2026.</em></p>
<p>A GM game is a good fit for a phone: there are no reflexes involved, and a few minutes is enough to sim a week and make a move. These are the options worth knowing about, with what each is like on a small screen. We make BS Hoops and have tried to be fair to the others.</p>

<h2>1. BS Hoops</h2>
<p><strong>How you get it:</strong> open it in your phone's browser. Nothing to install. | <strong>Price:</strong> Free (optional Premium)</p>
<p>BS Hoops is a browser game with a layout made for phones. The menu opens from a button at the top left, and the sim buttons (Sim Day, Sim Week and a jump to the trade deadline) sit in a bar at the bottom of the screen. Setting a lineup is tap, then tap: pick a player, then the player he swaps with. You can watch your own games live from the next-game card on the Dashboard. A new league starts from the real 2026-27 season, and the full game is there on a phone: trades with salary matching, the draft, free agency and the cap.</p>
<p><strong>Best for:</strong> a full GM game with real current rosters and no download.</p>

<h2>2. Hoop Land</h2>
<p><strong>How you get it:</strong> a mobile app, also on PC.</p>
<p>A retro-styled 2D basketball game that mixes playable arcade-style games with franchise management, including college and pro modes. It is a phone app, so the controls and screens are made for touch. The management side is lighter than a dedicated GM sim, but it is the one option here where you play the games yourself.</p>
<p><strong>Best for:</strong> playing games on your phone with a franchise around them.</p>

<h2>3. Basketball GM</h2>
<p><strong>How you get it:</strong> open it in your phone's browser. | <strong>Price:</strong> Free</p>
<p>The free, open-source sim that defined the genre also runs in a phone browser. It is the deepest and most customizable option, with a dense, table-driven interface that asks for some scrolling and zooming on a small screen. Games are followed through text play-by-play and box scores.</p>
<p><strong>Best for:</strong> maximum depth, if you do not mind tables on a phone.</p>

<h2>What About NBA 2K?</h2>
<p>The MyLeague and MyGM franchise modes compared elsewhere on this site are part of the console and PC game, so they are not a phone option in the same sense. See <a href="/vs/nba-2k-myleague">BS Hoops vs NBA 2K MyLeague</a> for how they differ.</p>

<h2>Quick Comparison</h2>
<table>
  <thead>
    <tr>
      <th>Game</th>
      <th>On a phone</th>
      <th>Play or watch games</th>
      <th>Best for</th>
    </tr>
  </thead>
  <tbody>
    <tr><td>BS Hoops</td><td>Browser, phone layout</td><td>Watch live</td><td>Cap, trades, real rosters</td></tr>
    <tr><td>Hoop Land</td><td>App</td><td>Play, 2D</td><td>Playable games plus franchise</td></tr>
    <tr><td>Basketball GM</td><td>Browser</td><td>Text play-by-play</td><td>Depth and customization</td></tr>
  </tbody>
</table>

<h2>Why Browser Games Work Well on Phones</h2>
<ul>
  <li><strong>No install and no storage.</strong> Open a tab and you are in your league.</li>
  <li><strong>Nothing to update.</strong> You always get the current version.</li>
  <li><strong>The same league on every device.</strong> In BS Hoops, sign in and turn on Cloud Saves on one device, then press Restore on the other.</li>
  <li><strong>Short sessions work.</strong> The game saves automatically after every action, so you can stop mid-week and pick it up later.</li>
</ul>
<p>One caution: a league that is only saved in your phone's browser is deleted if you clear that browser's data. Cloud Saves is the backup.</p>

<h2>Frequently Asked Questions</h2>
<h3>Is there a BS Hoops app?</h3>
<p>There is nothing to download from an app store. BS Hoops runs in your phone's browser.</p>

<h3>Does it work on both iPhone and Android?</h3>
<p>Yes. It runs in any modern browser.</p>

<h3>Can I move my league from my computer to my phone?</h3>
<p>Yes. Sign in on your computer and turn on Cloud Saves in Settings. On your phone, sign in to the same account and press Restore on the league.</p>

<h3>Do I need an account to play on a phone?</h3>
<p>No. You can start a league without one. An account is only needed for Cloud Saves, Premium and the Global GM Board, the online ranking of players.</p>

<p><strong><a href="/">Play BS Hoops on Your Phone, Free</a></strong></p>
`,
  },
];

export function getPageBySlug(section: string, slug: string): SEOPage | undefined {
  return seoPages.find(p => p.section === section && p.slug === slug);
}

export function getPagesBySection(section: string): SEOPage[] {
  return seoPages.filter(p => p.section === section);
}
