import { NextResponse } from 'next/server';
import { evaluateTradeMachine } from '@/lib/tradeMachine/server';
import type { TMSide } from '@/lib/tradeMachine/types';

/**
 * POST /api/trade-machine — run the game's trade evaluator on a public trade
 * machine deal: { a: { team, players, picks }, b: { ... } } → verdict.
 * Node runtime: the league is built from the roster file on disk.
 */
export const runtime = 'nodejs';

function side(v: unknown): TMSide | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const strs = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string').slice(0, 20) : []);
  if (typeof o.team !== 'string') return null;
  return { team: o.team.toUpperCase().slice(0, 4), players: strs(o.players), picks: strs(o.picks) };
}

export async function POST(req: Request) {
  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Bad request.' }, { status: 400 }); }
  const b = body as { a?: unknown; b?: unknown } | null;
  const a = side(b?.a);
  const bb = side(b?.b);
  if (!a || !bb) return NextResponse.json({ error: 'Pick two teams.' }, { status: 400 });
  const res = evaluateTradeMachine(a, bb);
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: 400 });
  return NextResponse.json(res.verdict);
}
