import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { safeTeamLogoUrl } from '@/../apps/bs-basketball/src/lib/data/realTeamLogos';

const BLOCKED_SAMPLE = (() => {
  const src = readFileSync(join(process.cwd(), 'apps/bs-basketball/src/lib/data/realTeamLogos.ts'), 'utf8');
  return /'(https:[^']+)'/.exec(src)![1];
})();

describe('BS Hoops real team logos', () => {
  it('drops logo URLs that older saved leagues still carry', () => {
    expect(safeTeamLogoUrl(BLOCKED_SAMPLE)).toBeUndefined();
    expect(safeTeamLogoUrl('')).toBeUndefined();
    expect(safeTeamLogoUrl(undefined)).toBeUndefined();
  });

  it('keeps other logo URLs (a player’s own imported league art)', () => {
    expect(safeTeamLogoUrl('https://example.com/my-team.png')).toBe('https://example.com/my-team.png');
  });

  it('ships no team logo URL in any bundled NBA roster file', () => {
    const dir = join(process.cwd(), 'apps/bs-basketball/public/rosters');
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.json'))) {
      const teams = (JSON.parse(readFileSync(join(dir, f), 'utf8')).teams ?? []) as { abbrev: string; imgURL?: string }[];
      for (const t of teams) expect(t.imgURL ?? '', `${f} ${t.abbrev}`).toBe('');
    }
  });
});
