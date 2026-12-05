import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  applyPhotoBackfill,
  flagRealPlayersWithoutPhoto,
  isRealRosterLeague,
  needsPhotoBackfill,
  type PhotoIndex,
} from '@/lib/data/photoBackfill';

type P = { id: string; firstName: string; lastName: string; photoUrl?: string; realNoPhoto?: boolean };

const real = (pid: number, name: string, photoUrl?: string): P => {
  const [firstName, lastName] = name.split(' ');
  return { id: `player-${pid}`, firstName, lastName, photoUrl };
};
const generated = (n: number): P => ({ id: `0000-uuid-${n}`, firstName: 'Gen', lastName: `Player${n}` });

/** Three real players with photos, two without, two generated rookies. */
const realLeague = (): P[] => [
  real(1, 'Josh Allen', 'https://img/1.png'),
  real(2, 'James Cook', 'https://img/2.png'),
  real(3, 'Dalton Kincaid', 'https://img/3.png'),
  real(14182, 'Brock Lampe'),
  real(5, 'Nobody Known'),
  generated(1),
  generated(2),
];

const index: PhotoIndex = { players: { '14182': ['Brock Lampe', 'https://img/lampe.png'] } };

describe('photo backfill', () => {
  it('tells a real-roster league from an era or fictional one', () => {
    expect(isRealRosterLeague(realLeague())).toBe(true);
    // Era rosters ship with every photo cleared.
    expect(isRealRosterLeague([real(1, 'Joe Montana'), real(2, 'Jerry Rice')])).toBe(false);
    expect(isRealRosterLeague([generated(1), generated(2)])).toBe(false);
  });

  it('at import, marks real players with no photo and leaves everyone else', () => {
    const players = realLeague();
    expect(flagRealPlayersWithoutPhoto(players)).toBe(2);
    expect(players.filter(p => p.realNoPhoto).map(p => p.lastName)).toEqual(['Lampe', 'Known']);
    expect(needsPhotoBackfill(players)).toBe(false);
  });

  it('does not mark anyone in an era roster', () => {
    const players = [real(1, 'Joe Montana'), real(2, 'Jerry Rice')];
    expect(flagRealPlayersWithoutPhoto(players)).toBe(0);
    expect(players.some(p => p.realNoPhoto)).toBe(false);
  });

  it('gives an old save the headshot and marks real players still without one', () => {
    const players = realLeague();
    expect(needsPhotoBackfill(players)).toBe(true);
    const out = applyPhotoBackfill(players, index);
    expect(out.filled).toBe(1);
    expect(out.flagged).toBe(1);
    const byName = Object.fromEntries(out.players.map(p => [p.lastName, p]));
    expect(byName.Lampe.photoUrl).toBe('https://img/lampe.png');
    expect(byName.Lampe.realNoPhoto).toBeUndefined();
    expect(byName.Known.realNoPhoto).toBe(true);
    expect(byName.Player1.realNoPhoto).toBeUndefined();
    expect(byName.Allen.photoUrl).toBe('https://img/1.png');
    expect(needsPhotoBackfill(out.players)).toBe(false);
  });

  it('upgrades a marked player once the index has his photo', () => {
    const players = realLeague();
    flagRealPlayersWithoutPhoto(players);
    const lampe = applyPhotoBackfill(players, index).players.find(p => p.lastName === 'Lampe')!;
    expect(lampe.photoUrl).toBe('https://img/lampe.png');
    expect(lampe.realNoPhoto).toBeUndefined();
  });

  it('ignores an index entry whose name does not match the pid', () => {
    const players = realLeague().map(p => (p.lastName === 'Lampe' ? { ...p, firstName: 'Someone', lastName: 'Else' } : p));
    const out = applyPhotoBackfill(players, index);
    expect(out.filled).toBe(0);
    expect(out.players.find(p => p.lastName === 'Else')!.photoUrl).toBeUndefined();
  });

  it('returns the same array when there is nothing to do', () => {
    const era = [real(1, 'Joe Montana'), real(2, 'Jerry Rice')];
    expect(applyPhotoBackfill(era, index).players).toBe(era);
  });
});

describe('nfl-2026-photos.json', () => {
  const dir = path.resolve(__dirname, '../../public/rosters');
  const photos = JSON.parse(fs.readFileSync(path.join(dir, 'nfl-2026-photos.json'), 'utf8')) as PhotoIndex;
  const roster = JSON.parse(fs.readFileSync(path.join(dir, 'FBGM_NFL_Roster_2026_Updated.json'), 'utf8')) as {
    players: { pid: number; firstName: string; lastName: string; imgURL?: string }[];
  };

  // If this fails, run: python3 scripts/build_photo_index.py
  it('matches the bundled roster', () => {
    const expected: PhotoIndex['players'] = {};
    for (const p of roster.players) {
      const url = p.imgURL ?? '';
      if (/^(https?:)?\/\//i.test(url) || url.startsWith('data:image/')) {
        expected[String(p.pid)] = [`${p.firstName} ${p.lastName}`, url];
      }
    }
    expect(photos.players).toEqual(expected);
  });

  it('has Brock Lampe, whose wrong face started this', () => {
    expect(photos.players['14182']).toEqual([
      'Brock Lampe',
      'https://a.espncdn.com/combiner/i?img=/i/headshots/nfl/players/full/4875767.png&h=300&w=200&scale=crop',
    ]);
  });
});
