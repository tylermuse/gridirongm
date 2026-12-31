/**
 * Blog posts (docs/college/NEXT-BUILD.md step 22). Each one explains a part of
 * the game as it actually works; keep them in step with the help sheet.
 */
import { APP_NAME } from '../config';

export interface Post {
  slug: string;
  title: string;
  description: string;
  /** ISO date. */
  date: string;
  /** Sections: a heading and its paragraphs. */
  sections: { heading: string; paragraphs: string[] }[];
}

export const POSTS: Post[] = [
  {
    slug: 'how-recruiting-works',
    title: 'How recruiting works',
    description: `Stars, points, visits and signing day: how you build a class in ${APP_NAME}.`,
    date: '2026-12-30',
    sections: [
      {
        heading: 'A new class every season',
        paragraphs: [
          'Every season brings a new class of about 3,200 high school prospects, rated from two to five stars. You cannot see their exact ratings. You see stars and a range, and scouting a prospect narrows the range.',
          'Each prospect keeps a list of the programs he is considering and cares about six things in his own proportions: playing time, staying close to home, the program\'s prestige, NIL money, a steady coaching staff and a path to the pros.',
        ],
      },
      {
        heading: 'Points, not a spreadsheet',
        paragraphs: [
          'You get about 120 recruiting points a week, more or fewer depending on how well your coordinators recruit. You spend them on six actions: scout, contact, offer, visit, pitch and an NIL offer.',
          'A pitch works best when you sell what the prospect cares about. A visit is the strongest move you have, and it only happens in a week you play at home. If you would rather coach, leave auto-recruit on and your staff spends the points for you.',
        ],
      },
      {
        heading: 'Commitments can flip',
        paragraphs: [
          'A prospect commits when one program leads his list by enough. Commitments are not final. A rival who catches up can flip him, and so can you.',
          'It all settles on signing day in the offseason. Most commitments hold, the undecided make up their minds, and every class in the country gets a rank. The best players in a class count the most toward that rank, so ten great signees can beat twenty good ones.',
        ],
      },
    ],
  },
  {
    slug: 'take-your-players-to-the-pros',
    title: 'Take your players to the pros',
    description: `Every season of ${APP_NAME} ends with a draft class you can load into BS Football.`,
    date: '2026-12-30',
    sections: [
      {
        heading: 'Your league makes a draft class',
        paragraphs: [
          'When a season ends, the seniors who are out of eligibility and the underclassmen good enough to leave early make up that year\'s draft class: the 314 best players leaving college football in your league.',
          'Each one carries the career he actually had with you. That means his real college statistics from your seasons, the awards he won, and the school he played for.',
        ],
      },
      {
        heading: 'Load it into BS Football',
        paragraphs: [
          'From the Draft page you can save the class as a file. BS Football reads that file on its draft-class import screen, and the players show up as that league\'s rookies with their college history attached.',
          'A player who was on your team is marked "You coached him" on his draft card. The quarterback you signed as a three-star and built into a starter is now a name on your pro draft board.',
        ],
      },
      {
        heading: 'Why it matters for recruiting',
        paragraphs: [
          'Prospects care about a path to the pros. The more of your players at a position who reach the draft, the stronger your pitch to the next one at that position. The two games feed each other.',
        ],
      },
    ],
  },
  {
    slug: 'your-first-season',
    title: 'Your first season: a beginner\'s guide',
    description: `What to do in your first year running a program in ${APP_NAME}, from picking a school to signing day.`,
    date: '2026-12-30',
    sections: [
      {
        heading: 'Pick a program that fits how you want to play',
        paragraphs: [
          'There are 138 programs and they are not equal. Every school expects a number of wins out of 12, set by its prestige: about six at an average program and up to about ten at the top. Its yearly NIL money runs from $1M at the smallest programs to $18M at the biggest.',
          'A big program gives you money and a roster full of talent, along with a fan base that calls eight wins a bad year. A small one gives you patience. If you want to learn the game without being fired, start in the middle.',
        ],
      },
      {
        heading: 'Three things to do before week 1',
        paragraphs: [
          'Open the Depth Chart tab on the Roster page. Every depth chart is sorted with the best players first when a season starts, so it is usually sensible, but this is where you decide who starts.',
          'Open NIL Money and look at the split between keeping players, the transfer portal and recruits. You can only change it before week 1. After that it is fixed for the year.',
          'Open Recruits. Your staff has already filled your board with prospects a program at your level can get. Scout a few at the positions you need and make your first offers, because a prospect can only commit to a program that has offered him.',
        ],
      },
      {
        heading: 'Playing the season',
        paragraphs: [
          'The bar at the top of every page moves the season along. "Sim Week" plays every game of the next week, yours included, and "Sim Season" plays everything that is left. To watch your own game instead, use "Watch Live".',
          'Recruiting runs alongside the games. You get about 120 points a week and they do not carry over. With "Auto-recruit every week" on, which is how a league starts, your staff spends whatever you leave unspent, so simming ahead does not cost you a class.',
          'Visits are your strongest move and only happen in weeks you play at home. They are settled when the game is played: win in front of a prospect and it helps a lot.',
        ],
      },
      {
        heading: 'The postseason and the offseason',
        paragraphs: [
          'After week 14 the button becomes "Play next round". The conference championships come first, then each round of the playoff, with bowl games for teams that won six or more and missed the playoff.',
          'Then the offseason runs in five steps, one each time you press "Continue": departures, the transfer portal, player development, signing day and the start of the new season. The Offseason page shows what each step did to your roster.',
        ],
      },
      {
        heading: 'What new players miss',
        paragraphs: [
          'A commitment is a promise, not a signature. A prospect marked "At risk" has a rival close behind, and if you stop contacting him he can flip before signing day.',
          'Your job is on the line. A season two and a half wins or more below what your school expects is a bad season, and three bad seasons in a row gets you fired. The Coaching Staff page shows your job security as Safe, Warm or Hot.',
        ],
      },
    ],
  },
  {
    slug: 'how-the-transfer-portal-works',
    title: 'How the transfer portal works',
    description: `Ten days each winter decide a lot of your roster. Here is how the transfer portal works in ${APP_NAME}.`,
    date: '2026-12-30',
    sections: [
      {
        heading: 'Ten days every winter',
        paragraphs: [
          'The portal opens in the offseason, right after departures, and stays open for ten days. Each press of "Continue" is one day. If you would rather not watch, "Sim to the end of the window" plays the remaining days at once.',
          'Players enter because they want to play more, want a bigger program, are unhappy or want a fresh start. Most of them are backups who are good enough to start somewhere else. Some of yours will go in, and you cannot talk a player out of it.',
        ],
      },
      {
        heading: 'Finding players',
        paragraphs: [
          'The Transfer Portal page lists every player in it with his real overall rating and potential. Unlike high school prospects, transfers need no scouting: they have already played college football.',
          'Each row also shows the school he is leaving, where he would sit on your depth chart and a "Likes you" number from 0 to 100. That number comes from your prestige, how much he would play for you and whether you are in his home state. The filter "Would make your two-deep" is the quickest way to find players who would actually help.',
        ],
      },
      {
        heading: 'Making offers',
        paragraphs: [
          'Offering a spot costs no recruiting points, and you can have 12 offers open at once. Each player makes up his mind on his own day and takes the offer he likes best, so an offer can sit for days and then lose to a school he likes more. "You lead" means you are his favourite of the schools that have offered so far.',
          'A player with no offers after a few days takes a place at a program that is short at his position. On the last day he may go back to his old school if it still has room.',
        ],
      },
      {
        heading: 'What a transfer costs',
        paragraphs: [
          'Players rated below 66 are free. Anyone better costs one and a half times what he would have asked to stay at his old school, paid from the portal share of your NIL money when he joins. You cannot offer a player who costs more than the portal money you have left.',
          'Roster room is the other limit. Your open spots are 85 minus your roster minus your committed recruits, so a transfer never takes a recruit\'s place. With no open spot, you cannot make an offer.',
        ],
      },
      {
        heading: 'Keeping your own players out of it',
        paragraphs: [
          'The best defence is money and playing time. Before the portal opens, every player of yours rated 66 or better asks for NIL money. A player you pay is half as likely to enter the portal, and one you turn down is more likely to.',
          'A coaching change stirs things up too. Players enter the portal more often in the winter their head coach changes, which is worth remembering before you replace yours.',
        ],
      },
    ],
  },
  {
    slug: 'nil-money-explained',
    title: 'NIL money, explained',
    description: `Every program in ${APP_NAME} has a yearly NIL budget. How you split it shapes your roster.`,
    date: '2026-12-30',
    sections: [
      {
        heading: 'One budget, three jobs',
        paragraphs: [
          'Your program has a yearly NIL budget that depends on its prestige: $1M for the least prestigious programs and up to $18M for the most. The NIL Money page shows yours.',
          'It is split three ways. Unless you change it, 40% goes to keeping your players, 20% to the transfer portal and 40% to recruits. You can move the split in 5% steps, but only before week 1. After that it is set for the year, nothing carries over and no deal lasts longer than a season.',
        ],
      },
      {
        heading: 'Keeping players',
        paragraphs: [
          'Each winter, after departures and before the portal opens, every player of yours rated 66 or better asks for money. The asks climb steeply with ability: about $130K for a player rated 70 and about $650K for one rated 80.',
          'Your staff pays the best players first until the money runs out. You can overrule them with "Stop paying" and "Pay him". It matters, because a player you pay is half as likely to enter the portal, and a player you turn down is more likely to leave.',
        ],
      },
      {
        heading: 'Transfers and recruits',
        paragraphs: [
          'Portal money pays for the transfers you bring in. A transfer costs one and a half times what he would have asked to stay where he was, and players rated below 66 are free.',
          'Recruit money is for NIL offers to high school prospects. An offer is a yearly figure, it can be raised but not lowered, and it matters most to prospects who care about NIL money. To the others it is one factor among six.',
        ],
      },
      {
        heading: 'How to think about the split',
        paragraphs: [
          'There is no right answer, which is the point. A program with a good, young roster has the most to lose in the portal and may want more than 40% for keeping players. A program with holes to fill this year may want more portal money, since transfers can start straight away.',
          'A small program cannot win a bidding war with a big one whatever its split. It has to recruit the prospects who care about other things: playing time, staying close to home, a steady coaching staff.',
        ],
      },
    ],
  },
  {
    slug: 'keeping-your-job',
    title: 'Expectations, job security and moving up',
    description: `What your school expects, how you get fired and how a bigger school comes calling in ${APP_NAME}.`,
    date: '2026-12-30',
    sections: [
      {
        heading: 'You are the general manager',
        paragraphs: [
          'In this game you run the program. A head coach, two coordinators and seven position coaches work for you. Each has a Teaching rating and a Recruiting rating from 20 to 95, where 50 is ordinary.',
          'Teaching decides development: each offseason a player can gain or lose an extra point of overall from his position coach, his coordinator and the head coach. Recruiting decides how many recruiting points you get each week.',
        ],
      },
      {
        heading: 'What your school expects',
        paragraphs: [
          'Every school expects a number of wins out of 12, set by its prestige. An average program expects about six. The very top expects about ten. The number is on the Coaching Staff page.',
          'A season two and a half wins or more short of that is a bad season. A season at or above expectations wipes the slate clean. Your job security reads Safe, Warm or Hot, and it is your job at stake, not your head coach\'s.',
        ],
      },
      {
        heading: 'Getting fired',
        paragraphs: [
          'After three bad seasons in a row you are fired. The game does not end: you must take one of three jobs at smaller programs and start again from there.',
          'Other schools play by similar rules. Each winter some head coaches are fired, older ones retire and winning coaches at small programs get hired by bigger ones. The list appears with the offseason\'s departures.',
        ],
      },
      {
        heading: 'Moving up',
        paragraphs: [
          'After a season better than your school expected, a bigger school with an opening may offer you its job. You can get up to three offers, and they stand until the portal opens. You cannot apply for a job.',
          'Taking one is permanent. You get that school\'s roster, head coach and staff, its recruiting class and its NIL money, and your recruiting board starts empty.',
        ],
      },
      {
        heading: 'Changing your staff',
        paragraphs: [
          'In the winter you can replace up to two coaches, the head coach included. Pick the coach, look at three candidates and hire one. Assistants also leave or retire on their own and are replaced for you.',
          'Think before you change the head coach. Prospects who care about a steady coaching staff see a new head coach as starting from the bottom, and your players enter the portal more often the winter he changes.',
        ],
      },
    ],
  },
  {
    slug: 'how-player-ratings-work',
    title: 'How player ratings work, and why 75 is elite',
    description: `College ratings in ${APP_NAME} run lower than the pros. Here is how to read OVR, POT and stars.`,
    date: '2026-12-30',
    sections: [
      {
        heading: 'A lower scale than the pros',
        paragraphs: [
          'If you come from a pro football game, the numbers here will look low. That is deliberate. A player rated about 75 overall is already in the best one percent in the country, and the best player in college football is usually rated 78 to 80.',
          'Ratings above 76 are squeezed and grow slowly, so the gap between a very good college player and a great one is a few points, not twenty.',
        ],
      },
      {
        heading: 'Where to see what a number means',
        paragraphs: [
          'A player\'s page shows his "National standing": the top percent of the country he sits in and his rank at his position. The Roster page has a line beginning "How to read OVR:" with today\'s numbers for your league.',
          'OVR is how good a player is now. POT is how good he could become. Growth slows as a player nears his potential.',
        ],
      },
      {
        heading: 'Stars are a guess, ratings are the truth',
        paragraphs: [
          'A recruit\'s stars and rank are scouts\' opinions and are sometimes wrong. Scouting a prospect, up to three times, narrows the range shown for his real overall and potential. On signing day you see the real numbers for everyone you signed.',
          'A typical five-star arrives rated near 69 and leaves near 75. A three-star who was underrated can end up just as good, which is why scouting is worth the points.',
        ],
      },
      {
        heading: 'How players improve',
        paragraphs: [
          'Players improve each offseason, most in their first years. Some jump a lot and some stall. Your coaches matter: a good position coach can add a point a year and a poor one can cost you a point.',
          'Players get five seasons, and there are no redshirts. Juniors and older players with a high draft grade may leave early for the pros, so the better you develop someone, the more likely you are to lose him a year sooner.',
        ],
      },
    ],
  },
  {
    slug: 'rankings-and-the-playoff',
    title: 'The Top 25, the committee and the playoff',
    description: `How teams are ranked and how the playoff field is chosen in ${APP_NAME}.`,
    date: '2026-12-30',
    sections: [
      {
        heading: 'Two kinds of ranking',
        paragraphs: [
          'The Top 25 page ranks teams every week. Before week 10 it is a poll that leans on rosters early in the year and on results later. From week 10 it becomes the Committee ranking, based on record, strength of schedule and how well a team has played.',
          'After the conference championships it shows the Final ranking. That is the one that seeds the playoff.',
        ],
      },
      {
        heading: 'Who gets in',
        paragraphs: [
          'The playoff has 12 teams in the 2026 season and 24 from 2027. The champions of the ACC, Big Ten, Big 12 and SEC are in automatically, along with one team from the other conferences. The rest of the field is the best-ranked teams left.',
          'The top four seeds skip the first round, or the top eight in the 24-team playoff. Early rounds are played at the better seed\'s stadium and later rounds at neutral sites. The bracket is fixed and is not reseeded.',
        ],
      },
      {
        heading: 'The rest of the postseason',
        paragraphs: [
          'Teams with six or more wins that miss the playoff play in bowl games, alongside the playoff\'s first round. Postseason games are simulated one stage at a time and do not change the records shown in Standings.',
          'Awards come after the national championship: Player of the Year and four finalists, the best player at each position group and in each conference, and two All-America teams. Until then the Awards page shows the race.',
        ],
      },
      {
        heading: 'What it means for scheduling your ambitions',
        paragraphs: [
          'Winning your conference is the surest way in if you play in one of the four biggest leagues. Elsewhere only one team is guaranteed a place, so a single loss can decide your season.',
          'Either way, the committee looks at who you played and how you played them, not only at your record. A strong team with two losses can finish ahead of a weaker one with one.',
        ],
      },
    ],
  },
];

export const postBySlug = (slug: string): Post | undefined => POSTS.find(p => p.slug === slug);
