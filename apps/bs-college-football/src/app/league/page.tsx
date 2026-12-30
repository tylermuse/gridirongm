'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** The league's front page arrives with the season pages. Until then, go to the roster. */
export default function LeagueIndexPage() {
  const router = useRouter();
  useEffect(() => { router.replace('/league/roster'); }, [router]);
  return null;
}
