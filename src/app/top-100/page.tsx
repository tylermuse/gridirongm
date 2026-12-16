'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { useGameStore } from '@/lib/engine/store';
import { GameShell } from '@/components/game/GameShell';
import { SpectatorBanner } from '@/components/game/SpectatorBanner';
import { RankingsTabs } from '@/components/awards/RankingsTabs';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { TeamLogo } from '@/components/ui/TeamLogo';

const LIST_SIZE = 100;

function ratingColor(val: number): string {
  if (val >= 85) return 'text-green-600';
  if (val >= 70) return 'text-blue-600';
  if (val >= 55) return 'text-amber-600';
  return 'text-red-600';
}

export default function Top100Page() {
  const { players, teams, freeAgents, userTeamId, season } = useGameStore();

  const teamMap = useMemo(() => new Map(teams.map(t => [t.id, t])), [teams]);

  // "Active" = on a roster or in the free-agent pool. That leaves out retired
  // players and undrafted prospects, who also live in `players`.
  const top = useMemo(() => {
    const faSet = new Set(freeAgents);
    return players
      .filter(p => !p.retired && ((p.teamId != null && teamMap.has(p.teamId)) || faSet.has(p.id)))
      .sort((a, b) =>
        b.ratings.overall - a.ratings.overall
        || a.age - b.age
        || `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`))
      .slice(0, LIST_SIZE);
  }, [players, freeAgents, teamMap]);

  return (
    <GameShell>
      <div className="max-w-6xl mx-auto">
        <SpectatorBanner />
        <RankingsTabs />
        <div className="mb-5">
          <h2 className="text-2xl font-black font-display uppercase tracking-tight">Top 100 Players</h2>
          <p className="text-xs text-[var(--text-sec)] mt-1">
            Season {season} · The league&apos;s best players by overall rating, any position. Updates as ratings change.
          </p>
        </div>
        {top.length === 0 ? (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
            <div className="text-3xl mb-3">⭐</div>
            <h3 className="text-lg font-black mb-1">No players to rank yet</h3>
            <p className="text-sm text-[var(--text-sec)] max-w-md mx-auto">
              Start or load a league and the list will fill in here.
            </p>
          </div>
        ) : (
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[460px]">
                <thead>
                  <tr className="text-[var(--text-sec)] text-xs uppercase tracking-wider">
                    <th className="text-center pb-3 w-10">#</th>
                    <th className="text-left pb-3">Player</th>
                    <th className="text-center pb-3">Pos</th>
                    <th className="text-left pb-3">Team</th>
                    <th className="text-center pb-3">Age</th>
                    <th className="text-center pb-3">OVR</th>
                  </tr>
                </thead>
                <tbody>
                  {top.map((p, i) => {
                    const team = p.teamId ? teamMap.get(p.teamId) : undefined;
                    const isUser = !!team && team.id === userTeamId;
                    return (
                      <tr
                        key={p.id}
                        className={`border-t border-[var(--border)] ${
                          isUser ? 'bg-blue-500/5 font-semibold' : 'hover:bg-[var(--surface-2)]'
                        } transition-colors duration-150`}
                      >
                        <td className="py-2 text-center font-bold text-[var(--text-sec)] tabular-nums">{i + 1}</td>
                        <td className="py-2">
                          <Link href={`/player/${p.id}`} className="font-semibold hover:text-blue-400 transition-colors">
                            {p.firstName} {p.lastName}
                          </Link>
                        </td>
                        <td className="py-2 text-center">
                          <Badge variant="default" size="sm">{p.position}</Badge>
                        </td>
                        <td className="py-2 whitespace-nowrap">
                          {team ? (
                            <Link href={`/team/${team.id}`} className="inline-flex items-center gap-1.5 hover:text-blue-400 transition-colors">
                              <TeamLogo
                                abbreviation={team.abbreviation}
                                primaryColor={team.primaryColor}
                                secondaryColor={team.secondaryColor}
                                logoUrl={team.logoUrl}
                                size="xs"
                              />
                              {team.abbreviation}
                            </Link>
                          ) : (
                            <span className="text-[var(--text-sec)]">FA</span>
                          )}
                        </td>
                        <td className="py-2 text-center text-[var(--text-sec)]">{p.age}</td>
                        <td className={`py-2 text-center font-bold ${ratingColor(p.ratings.overall)}`}>
                          {p.ratings.overall}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>
    </GameShell>
  );
}
