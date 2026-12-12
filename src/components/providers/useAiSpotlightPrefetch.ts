'use client';

import { useEffect } from 'react';
import { useGameStore } from '@/lib/engine/store';
import { useAiCommentary } from '@/components/providers/useAiCommentary';
import { detectNarrativeMoment, fetchAiSpotlight, userPlayoffState } from '@/lib/engine/aiSpotlight';

/**
 * Starts the Premium AI Team Spotlight as soon as a sim lands on a spotlight
 * moment (week 1, trade deadline, playoffs, season over), from whatever page
 * the user simmed on. By the time they open the dashboard it's usually
 * written, so the Spotlight never opens on a template that later swaps out.
 *
 * Builds exactly the options the dashboard's TeamSpotlightSection builds, so
 * both resolve to the same cache key and only one request is made per moment.
 */
export function useAiSpotlightPrefetch() {
  const aiCommentary = useAiCommentary();
  const isSpectator = useGameStore(s => s.isSpectator ?? false);
  const userTeamId = useGameStore(s => s.userTeamId);
  const season = useGameStore(s => s.season);
  const week = useGameStore(s => s.week);
  const phase = useGameStore(s => s.phase);
  const record = useGameStore(s => {
    const t = s.teams.find(x => x.id === s.userTeamId);
    return t ? `${t.record.wins}-${t.record.losses}` : '';
  });
  const bracketSig = useGameStore(s =>
    (s.playoffBracket ?? []).map(m => `${m.id}:${m.homeTeamId ?? ''}:${m.awayTeamId ?? ''}:${m.winnerId ?? ''}`).join('|'));

  useEffect(() => {
    if (!aiCommentary || isSpectator || !userTeamId) return;
    // A sim writes several store fields in quick succession; let it settle so
    // we don't fire (and pay for) a request for an in-between state.
    const t = setTimeout(() => {
      const s = useGameStore.getState();
      const team = s.teams.find(x => x.id === s.userTeamId);
      if (!team) return;
      const ph = s.phase ?? 'regular';
      const narrative = detectNarrativeMoment(ph, s.week, s.leagueSettings?.tradeDeadlineWeek ?? 12, s.playoffBracket, team.id, s.playoffSeeds);
      if (narrative === 'weekly') return;
      const ps = userPlayoffState(ph, s.playoffBracket, team.id);
      if (ph === 'playoffs' && !ps.bracketReady) return;
      fetchAiSpotlight({
        team,
        roster: s.players.filter(p => p.teamId === team.id),
        allTeams: s.teams,
        allPlayers: s.players,
        season: s.season,
        week: s.week,
        phase: ph,
        narrative,
        newsItems: s.newsItems,
        draftResults: s.draftResults,
        playoffBracket: s.playoffBracket,
        playoffSeeds: s.playoffSeeds,
        champions: s.champions,
        seasonHistory: s.seasonHistory,
        tradeDeadlineWeek: s.leagueSettings?.tradeDeadlineWeek ?? 12,
        nextOpponentId: ph === 'playoffs'
          ? (ps.eliminated || ps.championshipDone ? null : ps.nextOpponentId)
          : undefined,
      });
    }, 750);
    return () => clearTimeout(t);
  }, [aiCommentary, isSpectator, userTeamId, season, week, phase, record, bracketSig]);
}
