import { describe, it, expect } from 'vitest';
import type { PlayoffMatchup } from '@/types';
import { buildChampionSummary, mvpStatLine, ordinal, pathLine, type ChampionState } from '@/lib/engine/championSummary';
import { championPalette } from '@/lib/championShareImage';

const team = (id: string, over: Record<string, unknown> = {}) => ({
  id, city: `${id} City`, name: `${id}s`, abbreviation: id, primaryColor: '#0B162A', secondaryColor: '#C83803',
  record: { wins: 13, losses: 4, ties: 0 }, ...over,
});

const game = (id: string, round: number, home: string, away: string, hs: number, as: number): PlayoffMatchup => ({
  id, round, conference: round === 4 ? 'Championship' : 'NC', homeTeamId: home, awayTeamId: away,
  homeSeed: 1, awaySeed: 2, homeScore: hs, awayScore: as, winnerId: hs > as ? home : away,
});

function state(over: Partial<ChampionState> = {}): ChampionState {
  return {
    season: 2026, userTeamId: 'CHI',
    teams: [team('CHI'), team('GB'), team('SF'), team('JAX')],
    players: [{ id: 'qb', firstName: 'Caleb', lastName: 'Williams', position: 'QB' }],
    schedule: [{ id: 'championship', season: 2026, played: true, playerStats: { qb: { passYards: 312, passTDs: 3, rushYards: 41 } } }],
    playoffBracket: [
      game('championship', 4, 'JAX', 'CHI', 24, 31),
      game('nc-div-0', 2, 'CHI', 'GB', 27, 20),
      game('nc-conf', 3, 'CHI', 'SF', 23, 17),
      game('ac-conf', 3, 'JAX', 'GB', 30, 10),
    ],
    champions: [{ season: 2024, teamId: 'CHI' }, { season: 2025, teamId: 'GB' }, { season: 2026, teamId: 'CHI' }],
    finalsMvpPlayerId: 'qb',
    ...over,
  } as unknown as ChampionState;
}

describe('buildChampionSummary', () => {
  it('is null unless the user holds this season\'s title', () => {
    expect(buildChampionSummary(state({ champions: [{ season: 2026, teamId: 'GB' }] }))).toBeNull();
    expect(buildChampionSummary(state({ champions: [{ season: 2025, teamId: 'CHI' }] }))).toBeNull();
  });

  it('tells the season: record, road, MVP and title count', () => {
    const s = buildChampionSummary(state())!;
    expect(s).toMatchObject({ season: 2026, city: 'CHI City', name: 'CHIs', record: '13-4', titleCount: 2, titleLine: 'Your 2nd title' });
    expect(s.path.map(p => `${p.label}: ${pathLine(p)}`)).toEqual([
      'Wild Card: Bye',
      'Divisional: W 27-20 vs GB',
      'Conference: W 23-17 vs SF',
      'Championship: W 31-24 vs JAX',
    ]);
    expect(s.mvp).toEqual({ name: 'Caleb Williams', position: 'QB', line: '312 pass yds, 3 TDs, 41 rush yds' });
  });

  it('has no bye for a team that played the Wild Card round, and shows ties in the record', () => {
    const s = buildChampionSummary(state({
      teams: [team('CHI', { record: { wins: 11, losses: 5, ties: 1 } }), team('GB'), team('SF'), team('JAX')] as never,
      playoffBracket: [game('nc-wc-0', 1, 'GB', 'CHI', 10, 13), game('championship', 4, 'CHI', 'JAX', 20, 17)],
      champions: [{ season: 2026, teamId: 'CHI' }],
    }))!;
    expect(s.record).toBe('11-5-1');
    expect(s.path.map(p => p.bye)).toEqual([false, false]);
    expect(s.titleLine).toBe('Your first title');
  });

  it('copes with no MVP on record', () => {
    expect(buildChampionSummary(state({ finalsMvpPlayerId: null }))!.mvp).toBeNull();
  });
});

describe('mvpStatLine', () => {
  it('picks the line that fits what he did', () => {
    expect(mvpStatLine({ rushYards: 148, rushTDs: 2 })).toBe('148 rush yds, 2 TDs');
    expect(mvpStatLine({ receivingYards: 121, receivingTDs: 1 })).toBe('121 rec yds, 1 TD');
    expect(mvpStatLine({ tackles: 9, sacks: 2, defensiveINTs: 1 })).toBe('9 tackles, 2 sacks, 1 INT');
    expect(mvpStatLine(undefined)).toBe('');
  });
});

describe('ordinal', () => {
  it('handles the teens', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 103].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '103rd']);
  });
});

describe('championPalette', () => {
  it('uses the primary colour, or the secondary when the primary is too pale for white text', () => {
    expect(championPalette({ primaryColor: '#0B162A', secondaryColor: '#C83803' }).bg).toBe('#0B162A');
    expect(championPalette({ primaryColor: '#FFFFFF', secondaryColor: '#003594' }).bg).toBe('#003594');
    expect(championPalette({ primaryColor: '#FFFFFF', secondaryColor: '#F5F5F5' }).bg).toBe('#1E3A8A');
  });
});
