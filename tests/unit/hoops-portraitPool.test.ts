import { describe, expect, it } from 'vitest';
import { avatarPhoto, pooledSkin, portraitFor } from '../../apps/bs-basketball/src/lib/portraits/portraitPool';
import pool from '../../apps/bs-basketball/src/lib/portraits/portraitPool.json';
import skins from '../../apps/bs-basketball/src/lib/portraits/portraitSkin.json';
import { existsSync } from 'node:fs';
import path from 'node:path';

const HEADS = path.resolve(__dirname, '../../apps/bs-basketball/public/players/heads');

describe('BS Hoops fictional headshot pool', () => {
  it('every pooled file exists and has a skin tone', () => {
    expect(pool.length).toBeGreaterThanOrEqual(700);
    for (const h of pool as { file: string }[]) {
      expect(existsSync(path.join(HEADS, h.file))).toBe(true);
      expect((skins as Record<string, string>)[h.file]).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('is stable per player and picks by position group', () => {
    const a = portraitFor('player-123', 'C');
    expect(a).toBe(portraitFor('player-123', 'C'));
    const centers = new Set((pool as { file: string; pos: string }[]).filter(h => h.pos === 'c').map(h => `/players/heads/${h.file}`));
    expect(centers.has(a!)).toBe(true);
  });

  it('keeps real photos, and real draft prospects get no made-up face', () => {
    expect(avatarPhoto({ id: 'x', sportData: { photoUrl: 'https://cdn/x.png', position: 'PG' } })).toBe('https://cdn/x.png');
    expect(avatarPhoto({ id: 'x', sportData: { position: 'PG', draftProjection: 3 } })).toBeUndefined();
    expect(avatarPhoto({ id: 'gen-1', sportData: { position: 'SF' } })).toMatch(/^\/players\/heads\/b\d{3}_\d\.webp$/);
    expect(pooledSkin({ id: 'x', sportData: { photoUrl: 'https://cdn/x.png' } })).toBeNull();
    expect(pooledSkin({ id: 'gen-1', sportData: { position: 'SF' } })).toMatch(/^#/);
  });
});
