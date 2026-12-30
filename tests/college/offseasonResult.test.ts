/** After each offseason step the bar at the top of the page says what the step did (offseason.ts). */
import { describe, it, expect } from 'vitest';
import rosterJson from '@/../apps/bs-college-football/src/lib/data/roster.json';
import { createLeague, type RosterFile } from '@/../apps/bs-college-football/src/lib/league/createLeague';
import { advanceOffseason, lastOffseasonResult, nextOffseasonLabel } from '@/../apps/bs-college-football/src/lib/league/offseason';
import { advancePostseason } from '@/../apps/bs-college-football/src/lib/league/postseason';
import { applyPatch } from '@/../apps/bs-college-football/src/lib/league/patch';
import { simWeek } from '@/../apps/bs-college-football/src/lib/league/simWeek';

describe('the result line after an offseason step', () => {
  it('says something after every press, from departures to signing day, and nothing outside the offseason', () => {
    let state = createLeague({ seed: 2026, userProgramId: 'tex', roster: rosterJson as unknown as RosterFile, now: 1 });
    expect(lastOffseasonResult(state)).toBeNull();
    for (;;) { const r = simWeek(state); if (!r) break; state = applyPatch(state, r.patch); }
    for (let i = 0; i < 10; i++) { const s = advancePostseason(state); if (!s) break; state = applyPatch(state, s.patch); }
    expect(nextOffseasonLabel(state.meta)).toBe('Departures');
    expect(lastOffseasonResult(state)).toBeNull();

    const seen: string[] = [];
    for (let presses = 0; nextOffseasonLabel(state.meta) && presses < 40; presses++) {
      const label = nextOffseasonLabel(state.meta)!;
      state = applyPatch(state, advanceOffseason(state)!.patch);
      const result = lastOffseasonResult(state);
      if (state.meta.phase === 'preseason') { expect(result).toBeNull(); break; }
      expect(result, `after "${label}"`).not.toBeNull();
      expect(result!.href).toMatch(/^\/league\/(offseason|portal|signing-day)$/);
      seen.push(`${label} → ${result!.text}`);
    }
    console.log(seen.filter((_, i) => i < 3 || i > 9).join('\n'));
    expect(seen.find(s => s.startsWith('Departures'))).toMatch(/Departures done: \d+ of your players left/);
    expect(seen.find(s => s.startsWith('Player development'))).toMatch(/Player development done: \d+ of your \d+ players improved.*The biggest jump was .+, \d+ to \d+ OVR\./);
    expect(seen.find(s => s.startsWith('Signing day'))).toMatch(/Signing day done: \d+ new players joined your roster, the No\. \d+ class/);
    expect(seen.filter(s => s.startsWith('Portal day')).length).toBe(10);
  }, 600_000);
});
