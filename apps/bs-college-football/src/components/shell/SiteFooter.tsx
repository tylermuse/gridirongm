'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { APP_NAME, COMPANY_NAME, DISCORD_URL, FOOTBALL_URL, HOOPS_URL } from '@/lib/config';

/**
 * Footer for every page outside a league: the links a visitor from search
 * needs to find the rest of the site, and the note about who we are not.
 * Inside a league the sidebar is the navigation, as with the header.
 */

const COLUMNS: { title: string; links: { label: string; href: string }[] }[] = [
  {
    title: 'Game',
    links: [
      { label: 'Pick your program', href: '/#pick' },
      { label: 'All 138 programs', href: '/programs' },
      { label: 'Sign up free', href: '/login?mode=up' },
    ],
  },
  {
    title: 'Learn',
    links: [
      { label: 'How the game works', href: '/blog' },
      { label: 'Your first season', href: '/blog/your-first-season' },
      { label: 'How recruiting works', href: '/blog/how-recruiting-works' },
      { label: 'The transfer portal', href: '/glossary/transfer-portal' },
      { label: 'NIL, explained', href: '/glossary/nil' },
      { label: 'Recruiting stars', href: '/glossary/recruiting-star-ratings' },
    ],
  },
  {
    title: 'Compare',
    links: [
      { label: 'vs EA Sports College Football', href: '/vs/ea-sports-college-football' },
      { label: 'vs Retro Bowl College', href: '/vs/retro-bowl-college' },
      { label: 'vs Football Coach: College Dynasty', href: '/vs/football-coach-college-dynasty' },
      { label: 'Best college football sim games', href: '/best/college-football-sim-games' },
      { label: 'College football games for PC', href: '/best/college-football-games-for-pc' },
      { label: 'NCAA Football 14 alternative', href: '/alternatives/ncaa-football-14-dynasty' },
    ],
  },
  {
    title: 'For fans',
    links: [
      { label: 'Recruiting fans', href: '/for/recruiting-fans' },
      { label: 'NFL draft fans', href: '/for/nfl-draft-fans' },
      { label: 'What is a college football GM sim?', href: '/glossary/college-football-gm-simulator' },
      { label: 'A free Dynasty mode alternative', href: '/alternatives/ea-sports-college-football' },
    ],
  },
  {
    title: 'Company',
    links: [
      { label: 'About', href: '/about' },
      { label: 'Contact', href: '/contact' },
      { label: 'Privacy', href: '/privacy' },
      { label: 'Terms', href: '/terms' },
      { label: 'Discord', href: DISCORD_URL },
      { label: 'BS Football', href: FOOTBALL_URL },
      { label: 'BS Hoops', href: HOOPS_URL },
    ],
  },
];

export function SiteFooter() {
  const pathname = usePathname();
  if (pathname.startsWith('/league') || pathname.startsWith('/login')) return null;
  return (
    <footer className="border-t bg-[var(--surface)]" style={{ borderColor: 'var(--border)' }}>
      <div className="mx-auto max-w-5xl px-4 pb-24 pt-10">
        <div className="grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-5">
          {COLUMNS.map(column => (
            <div key={column.title}>
              <h2 className="mb-2 text-xs font-bold uppercase tracking-wider">{column.title}</h2>
              <ul className="space-y-1.5">
                {column.links.map(link => (
                  <li key={link.href}>
                    {link.href.startsWith('http') ? (
                      <a href={link.href} className="text-sm text-[var(--text-sec)] hover:text-[var(--text)]">{link.label}</a>
                    ) : (
                      <Link href={link.href} className="text-sm text-[var(--text-sec)] hover:text-[var(--text)]">{link.label}</Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <p className="mt-8 text-xs leading-relaxed text-[var(--text-sec)]">
          &copy; {new Date().getFullYear()} {COMPANY_NAME}. {APP_NAME} is an independent football simulation and is not affiliated
          with or endorsed by the NCAA, any conference, any school or any player. Player ratings are made by the game.
        </p>
      </div>
    </footer>
  );
}
