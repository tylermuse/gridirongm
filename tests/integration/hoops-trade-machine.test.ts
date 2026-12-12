/**
 * BS Hoops public NBA trade machine (apps/bs-basketball/src/lib/tradeMachine):
 * built from the real roster file through the game's own import, validated
 * against team ownership, and judged by the Trade Center's evaluator.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import path from 'node:path';

type Server = typeof import('../../apps/bs-basketball/src/lib/tradeMachine/server');
let server: Server;

beforeAll(async () => {
  // The server module reads public/rosters relative to the app's cwd (as on Vercel).
  vi.spyOn(process, 'cwd').mockReturnValue(path.resolve(__dirname, '../../apps/bs-basketball'));
  server = await import('../../apps/bs-basketball/src/lib/tradeMachine/server');
}, 60_000);

describe('Hoops trade machine', () => {
  it('builds all 30 real teams with rosters, salaries and picks', () => {
    const d = server.getTradeMachineData();
    expect(d.teams).toHaveLength(30);
    for (const t of d.teams) {
      expect(t.players.length).toBeGreaterThanOrEqual(10);
      expect(t.payroll).toBeGreaterThan(0);
    }
    expect(d.teams.some(t => t.picks.length > 0)).toBe(true);
    expect(d.firstApron).toBeGreaterThan(d.taxLine);
  });

  it('rejects players or picks a team does not own, and empty deals', () => {
    const d = server.getTradeMachineData();
    const [x, y] = d.teams;
    const stranger = y.players[0].id;
    expect(server.evaluateTradeMachine({ team: x.abbrev, players: [stranger], picks: [] }, { team: y.abbrev, players: [], picks: [] }).ok).toBe(false);
    expect(server.evaluateTradeMachine({ team: x.abbrev, players: [], picks: ['2099-r1-nope'] }, { team: y.abbrev, players: [], picks: [] }).ok).toBe(false);
    expect(server.evaluateTradeMachine({ team: x.abbrev, players: [], picks: [] }, { team: y.abbrev, players: [], picks: [] }).ok).toBe(false);
    expect(server.evaluateTradeMachine({ team: x.abbrev, players: [], picks: [] }, { team: x.abbrev, players: [], picks: [] }).ok).toBe(false);
  });

  it('flags a lopsided salary dump into an over-cap team as illegal', () => {
    const d = server.getTradeMachineData();
    const over = d.teams.find(t => t.payroll > d.cap)!;
    const other = d.teams.find(t => t.abbrev !== over.abbrev)!;
    const cheap = [...over.players].filter(p => p.salary > 0).sort((a, b) => a.salary - b.salary)[0];
    const pricey = [...other.players].sort((a, b) => b.salary - a.salary)[0];
    const r = server.evaluateTradeMachine({ team: over.abbrev, players: [cheap.id], picks: [] }, { team: other.abbrev, players: [pricey.id], picks: [] });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.verdict.legal).toBe(false);
      expect(r.verdict.teams.find(t => t.abbrev === over.abbrev)!.salaryOk).toBe(false);
    }
  });
});
