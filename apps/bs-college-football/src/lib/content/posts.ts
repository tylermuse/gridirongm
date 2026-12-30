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
];

export const postBySlug = (slug: string): Post | undefined => POSTS.find(p => p.slug === slug);
