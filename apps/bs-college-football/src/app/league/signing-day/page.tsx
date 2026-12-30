'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ProgramLink, border, card } from '@/components/league/parts';
import { classRankingsSoFar } from '@/lib/league/signing';
import type { ClassRow, CollegePlayer, SigningNote } from '@/lib/league/types';
import { useLeague, type LeagueView } from '@/lib/store/leagueStore';

const stars = (n: number) => '★'.repeat(n);
const btn = 'rounded-lg border px-3 py-1.5 text-sm font-semibold hover:bg-[var(--surface-2)] disabled:opacity-40';

function ClassTable({ index, rows, title, note }: { index: LeagueView; rows: ClassRow[]; title: string; note: string }) {
  const me = index.user.id;
  const mine = rows.find(r => r.programId === me);
  const shown = rows.slice(0, 25);
  if (mine && mine.rank > 25) shown.push(mine);
  return (
    <section>
      <h2 className="mb-1 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">{title}</h2>
      <p className="mb-2 text-xs text-[var(--text-sec)]">{note}</p>
      <div className={`${card} overflow-x-auto`} style={border}>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[var(--border)] text-left text-xs uppercase tracking-wider text-[var(--text-sec)]">
              <th className="px-3 py-2 font-bold">Rank</th>
              <th className="px-3 py-2 font-bold">Program</th>
              <th className="px-3 py-2 text-right font-bold">Signed</th>
              <th className="px-3 py-2 text-right font-bold">5★</th>
              <th className="px-3 py-2 text-right font-bold">4★</th>
              <th className="px-3 py-2 text-right font-bold">3★</th>
              <th className="px-3 py-2 text-right font-bold">Score</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(row => {
              const program = index.programs.get(row.programId);
              return (
                <tr key={row.programId} className="border-t" style={{ ...border, background: row.programId === me ? 'var(--surface-2)' : undefined, fontWeight: row.programId === me ? 700 : undefined }}>
                  <td className="px-3 py-2 tabular-nums text-[var(--text-sec)]">{row.rank}</td>
                  <td className="px-3 py-2">{program ? <ProgramLink program={program} /> : row.programId}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{row.size}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{row.stars[0]}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{row.stars[1]}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{row.stars[2]}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{Math.round(row.score)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Announcement({ note, school, me }: { note: SigningNote; school: (id: string) => string; me: string }) {
  const verb = note.from ? <>flips from <b>{school(note.from)}</b> to <b>{school(note.to)}</b></>
    : note.over ? <>picks <b>{school(note.to)}</b> over {school(note.over)}</>
      : <>signs with <b>{school(note.to)}</b></>;
  const tone = note.to === me ? 'var(--positive, #15803d)' : note.from === me ? 'var(--negative, #b91c1c)' : undefined;
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 border-t px-3 py-2 first:border-t-0" style={border}>
      <span className="w-12 shrink-0 text-xs tabular-nums text-[var(--text-sec)]">#{note.rank}</span>
      <span className="font-semibold">{note.name}</span>
      <span className="text-xs text-[var(--text-sec)]">{note.position} · <span style={{ color: 'var(--accent)' }}>{stars(note.stars)}</span></span>
      <span style={{ color: tone }}>{verb}</span>
    </li>
  );
}

/** Signing day: the announcements one at a time, your class, and the class rankings. Before it, the rankings as they stand. */
export default function SigningDayPage() {
  const index = useLeague();
  const [revealed, setRevealed] = useState(0);
  const league = index?.league;
  const soFar = useMemo(() => (league && league.recruits.length ? classRankingsSoFar(league) : null), [league]);
  if (!index || !league) return null;
  const me = index.user.id;
  const school = (id: string) => index.programs.get(id)?.school ?? id;
  const day = league.meta.offseason?.signing;
  const arrived = (league.meta.offseason?.arrived ?? []).map(id => index.players.get(id)).filter((p): p is CollegePlayer => !!p && !!p.recruitRank);
  const mine = day?.classes.find(c => c.programId === me);
  const count = Math.min(revealed, day?.notes.length ?? 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="mb-1 text-2xl font-black font-display tracking-tight leading-tight">Signing Day</h1>
        <p className="text-sm text-[var(--text-sec)]">
          Commitments are only promises until signing day, in the offseason after the playoff. Then every prospect signs: most where they committed, a few somewhere else.
        </p>
      </div>

      {soFar && (
        <ClassTable index={index} rows={soFar} title={`Class of ${league.meta.season + 1}: rankings so far`}
          note="From commitments. Nothing is final until signing day, and a commitment can still flip." />
      )}
      {!soFar && !day && <p className={`${card} p-4 text-sm`} style={border}>Nobody has signed yet. Signing day is the third step of the offseason.</p>}

      {day && (
        <>
          <section className={`${card} p-4`} style={border}>
            <h2 className="text-lg font-extrabold">The class of {day.season + 1} has signed</h2>
            <p className="mt-1 text-sm">
              {mine ? <>Your class ranks <b>{mine.rank}</b> of {day.classes.length}: {mine.size} signed, {mine.stars[0]} five-star, {mine.stars[1]} four-star, {mine.stars[2]} three-star.</> : null}
              {' '}{day.signed.toLocaleString()} prospects signed across the country, {day.flips} of them after flipping on the day.{day.walkOns ? ` ${day.walkOns} walk-ons filled out rosters.` : ''}
            </p>
          </section>

          <section>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Announcements <span className="font-normal text-[var(--text-sec)]">{count} of {day.notes.length}</span></h2>
              <button className={`${btn} ml-auto`} style={border} disabled={count >= day.notes.length} onClick={() => setRevealed(count + 1)}>Next announcement</button>
              <button className={btn} style={border} disabled={count >= day.notes.length} onClick={() => setRevealed(day.notes.length)}>Show all</button>
            </div>
            {count ? (
              <ul className={card} style={border}>
                {day.notes.slice(0, count).reverse().map((note, k) => <Announcement key={`${note.rank}-${k}`} note={note} school={school} me={me} />)}
              </ul>
            ) : <p className={`${card} p-4 text-sm text-[var(--text-sec)]`} style={border}>{day.notes.length} announcements, the biggest names last: the prospects you recruited, the day&apos;s flips and the top of the class.</p>}
          </section>

          {arrived.length > 0 && (
            <section>
              <h2 className="mb-1 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Your class <span className="font-normal text-[var(--text-sec)]">{arrived.length}</span></h2>
              <p className="mb-2 text-xs text-[var(--text-sec)]">Now that they are yours, you can see what they really are: overall, then potential.</p>
              <ul className={`${card} divide-y text-sm`} style={border}>
                {[...arrived].sort((a, b) => a.recruitRank! - b.recruitRank!).map(p => (
                  <li key={p.id} className="flex flex-wrap items-baseline gap-x-2 px-3 py-2" style={border}>
                    <span className="w-12 shrink-0 text-xs tabular-nums text-[var(--text-sec)]">#{p.recruitRank}</span>
                    <Link href={`/league/player/${p.id}`} className="font-semibold hover:underline">{p.firstName} {p.lastName}</Link>
                    <span className="text-xs text-[var(--text-sec)]">{p.subPosition ?? p.position} · <span style={{ color: 'var(--accent)' }}>{stars(p.stars)}</span> · {p.homeState}</span>
                    <span className="ml-auto tabular-nums"><strong>{p.ratings.overall}</strong> <span className="text-xs text-[var(--text-sec)]">/ {p.potential}</span></span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <ClassTable index={index} rows={day.classes} title={`Class of ${day.season + 1}: final rankings`}
            note="Each class is scored on who signed, with its best signees counting most." />
        </>
      )}
    </div>
  );
}
