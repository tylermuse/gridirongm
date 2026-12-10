import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { safeTeamLogoUrl } from '@/lib/data/realTeamLogos';

describe('real team logos', () => {
  it('drops logo URLs that older saved leagues still carry', () => {
    expect(safeTeamLogoUrl('https://i.imgur.com/1ib1Fpw.png')).toBeUndefined();
    expect(safeTeamLogoUrl('')).toBeUndefined();
    expect(safeTeamLogoUrl(undefined)).toBeUndefined();
  });

  it('keeps other logo URLs (a player’s own imported league art)', () => {
    expect(safeTeamLogoUrl('https://example.com/my-team.png')).toBe('https://example.com/my-team.png');
  });

  it('ships no team logo URL in any bundled NFL roster file', () => {
    const dir = join(process.cwd(), 'public/rosters');
    for (const f of readdirSync(dir).filter((n) => n.startsWith('FBGM_') && n.endsWith('.json'))) {
      const teams = JSON.parse(readFileSync(join(dir, f), 'utf8')).teams as { abbrev: string; imgURL?: string }[];
      for (const t of teams) expect(t.imgURL ?? '', `${f} ${t.abbrev}`).toBe('');
    }
  });
});
