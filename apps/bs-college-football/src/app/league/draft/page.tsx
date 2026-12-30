'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { saveDraftClass } from '@bs/core/supabase/draft-classes';
import { border, card } from '@/components/league/parts';
import { buildDraftClassFile, careerStats, draftClassFileName, draftClassOf, draftClassSeasons, projectedRound, type ExportedCollegeStats } from '@/lib/league/draftClass';
import { DRAFT_SLOTS } from '@/lib/league/tuning';
import { classLabel, type CollegePlayer, type PlayerSeasonStats } from '@/lib/league/types';
import { useLeague, useLeagueStore } from '@/lib/store/leagueStore';

/** The one or two numbers that say what he did, by position. */
function statLine(position: string, s: ExportedCollegeStats): string {
  const n = (v: number | undefined) => (v ?? 0).toLocaleString();
  if (position === 'QB') return `${n(s.passYards)} pass yds, ${n(s.passTDs)} TD, ${n(s.passINTs)} INT`;
  if (position === 'RB') return `${n(s.rushYards)} rush yds, ${n(s.rushTDs)} TD`;
  if (position === 'WR' || position === 'TE') return `${n(s.receptions)} rec, ${n(s.recYards)} yds, ${n(s.recTDs)} TD`;
  if (position === 'K') return s.fieldGoalPct !== undefined ? `${s.fieldGoalPct}% field goals` : '';
  if (position === 'OL' || position === 'P') return '';
  return `${n(s.tackles)} tackles, ${n(s.sacks)} sacks, ${n(s.interceptions)} INT`;
}

/** A season's draft class: your players who left for the pros, the whole class, and the file to take into BS Football. */
export default function DraftClassPage() {
  const index = useLeague();
  const commit = useLeagueStore(s => s.commit);
  const [chosen, setChosen] = useState<number | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const league = index?.league;
  const seasons = useMemo(() => (league ? draftClassSeasons(league) : []), [league]);
  const season = chosen ?? seasons[0];
  const players = useMemo(() => (league && season !== undefined ? draftClassOf(league, season) : []), [league, season]);
  const statsByPlayer = useMemo(() => {
    const map = new Map<string, PlayerSeasonStats[]>();
    const ids = new Set(players.map(p => p.id));
    for (const row of league?.playerSeasonStats ?? []) if (ids.has(row.playerId)) { if (!map.has(row.playerId)) map.set(row.playerId, []); map.get(row.playerId)!.push(row); }
    return map;
  }, [league, players]);
  if (!index || !league) return null;

  const rank = new Map(players.map((p, i) => [p.id, i + 1]));
  const mine = players.filter(p => p.departed!.programId === league.meta.userProgramId);
  const shown = showAll ? players : players.slice(0, 32);

  const exportClass = async () => {
    setBusy(true); setMessage(null);
    try {
      const built = buildDraftClassFile(league, season, new Date().toISOString());
      if (!built) return;
      // The export ids are saved first, so exporting again gives the same file.
      if (built.patch.players?.length) await commit(built.patch);
      const url = URL.createObjectURL(new Blob([JSON.stringify(built.file)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url; a.download = draftClassFileName(built.file);
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
      const downloaded = `Downloaded ${built.file.prospects.length} players as ${a.download}.`;
      setMessage(downloaded);
      // Signed in: the class is also saved to the account, where BS Football's import screen lists it.
      const saved = await saveDraftClass({
        leagueId: league.meta.id, leagueName: league.meta.name, season, draftYear: built.file.draftYear, json: JSON.stringify(built.file),
      });
      setMessage(`${downloaded} ${
        saved.ok ? 'Also saved to your account: in BS Football it is listed under Import Draft Class.'
          : saved.reason === 'signed-out' ? 'Sign in to also save it to your account, so BS Football can list it without the file.'
            : 'It could not be saved to your account this time; the downloaded file works the same way.'
      }`);
    } catch {
      setMessage('The file could not be made. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const row = (p: CollegePlayer) => {
    const r = rank.get(p.id)!;
    const line = statLine(p.position, careerStats(p, statsByPlayer.get(p.id) ?? []));
    return (
      <li key={p.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-3 py-2" style={border}>
        <span className="w-8 shrink-0 text-xs font-bold tabular-nums text-[var(--text-sec)]">{r}</span>
        <Link href={`/league/player/${p.id}`} className="min-w-0 truncate font-semibold hover:underline">{p.firstName} {p.lastName}</Link>
        <span className="shrink-0 text-xs text-[var(--text-sec)]">
          {p.subPosition ?? p.position} · {index.programs.get(p.departed!.programId)?.school} · {classLabel(p.classYear)} · {p.stars}-star recruit
        </span>
        <span className="ml-auto shrink-0 text-xs tabular-nums">
          <strong className="text-sm">{p.ratings.overall}</strong> OVR · grade {p.departed!.draftGrade} · {projectedRound(r)}
        </span>
        {(line || p.awards?.length) && (
          <span className="w-full pl-10 text-xs text-[var(--text-sec)]">
            {line}{line && p.awards?.length ? ' · ' : ''}{p.awards?.map(a => `${a.award} ${a.season}`).join(', ')}
          </span>
        )}
      </li>
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black font-display tracking-tight leading-tight">Draft class</h1>
        <p className="mt-1 text-sm text-[var(--text-sec)]">
          The players who left for the pros, best draft grade first. The first {DRAFT_SLOTS} are projected to be drafted; the rest are undrafted free agents.
        </p>
      </div>

      {!seasons.length ? (
        <p className={`${card} px-4 py-4 text-sm text-[var(--text-sec)]`} style={border}>
          No draft class yet. The first one is ready after “Departures” in the offseason.
        </p>
      ) : (
        <>
          <div className={`${card} flex flex-wrap items-center gap-3 px-4 py-3`} style={border}>
            <label className="text-sm font-semibold" htmlFor="class-season">Class of</label>
            <select id="class-season" value={season} onChange={e => { setChosen(Number(e.target.value)); setShowAll(false); setMessage(null); }}
              className="rounded-lg border bg-[var(--surface)] px-3 py-2.5 text-sm" style={border}>
              {seasons.map(s => <option key={s} value={s}>{s} season ({s + 1} draft)</option>)}
            </select>
            <span className="text-sm text-[var(--text-sec)]">{players.length} players</span>
            <button onClick={() => void exportClass()} disabled={busy}
              className="ml-auto rounded-lg px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60" style={{ background: 'var(--accent)' }}>
              {busy ? 'Working…' : 'Export draft class'}
            </button>
            <p className="w-full text-xs text-[var(--text-sec)]">
              Downloads one file with every player here. In BS Football, open the Draft page and choose Import Draft Class.
            </p>
            {message && <p className="w-full text-sm">{message}</p>}
          </div>

          <section>
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">Your players <span className="font-normal text-[var(--text-sec)]">{mine.length}</span></h2>
            {mine.length
              ? <ul className={`${card} divide-y text-sm`} style={border}>{mine.map(row)}</ul>
              : <p className="text-sm text-[var(--text-sec)]">None of your players made this class.</p>}
          </section>

          <section>
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]">The whole class</h2>
            <ul className={`${card} divide-y text-sm`} style={border}>{shown.map(row)}</ul>
            {!showAll && players.length > shown.length && (
              <button onClick={() => setShowAll(true)} className="mt-3 rounded-lg border px-4 py-2.5 text-sm font-semibold hover:bg-[var(--surface-2)]" style={border}>
                Show all {players.length}
              </button>
            )}
          </section>
        </>
      )}
    </div>
  );
}
