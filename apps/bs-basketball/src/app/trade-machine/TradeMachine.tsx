'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { trackEvent } from '@bs/core/analytics/track';
import {
  MAX_ASSETS_PER_SIDE, money, parseTradeQuery, textOn, tradeQuery,
  type TMData, type TMSide, type TMTeam, type TMTeamVerdict, type TMVerdict,
} from '@/lib/tradeMachine/types';

/**
 * The public NBA trade machine: two teams, what each sends, and the game's own
 * verdict (salary matching under the aprons + each AI front office's call).
 * The deal lives in the URL, so it can be shared and reopened.
 */
export function TradeMachine({ data, initialA, initialB }: { data: TMData; initialA: string; initialB: string }) {
  const teamByAbbrev = useMemo(() => new Map(data.teams.map(t => [t.abbrev, t] as const)), [data.teams]);
  const [a, setA] = useState<TMSide>({ team: initialA, players: [], picks: [] });
  const [b, setB] = useState<TMSide>({ team: initialB, players: [], picks: [] });
  const [verdict, setVerdict] = useState<TMVerdict | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [copied, setCopied] = useState(false);
  const loadedRef = useRef(false);

  // A shared link (?a=lal&b=dal&ap=..) reopens its deal.
  useEffect(() => {
    if (loadedRef.current) return;
    loadedRef.current = true;
    const q = parseTradeQuery(new URLSearchParams(window.location.search));
    if (!q || !teamByAbbrev.has(q.a.team) || !teamByAbbrev.has(q.b.team) || q.a.team === q.b.team) return;
    const keep = (s: TMSide) => {
      const t = teamByAbbrev.get(s.team)!;
      const ps = new Set(t.players.map(p => p.id));
      const ks = new Set(t.picks.map(p => p.id));
      return { team: s.team, players: s.players.filter(id => ps.has(id)), picks: s.picks.filter(id => ks.has(id)) };
    };
    setA(keep(q.a));
    setB(keep(q.b));
  }, [teamByAbbrev]);

  const empty = !a.players.length && !a.picks.length && !b.players.length && !b.picks.length;
  const query = tradeQuery(a, b);

  // Keep the URL in step with the deal (no navigation), and ask the game for its verdict.
  useEffect(() => {
    if (!loadedRef.current) return;
    window.history.replaceState(null, '', `${window.location.pathname}?${query}`);
    if (empty) { setVerdict(null); setError(null); return; }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setChecking(true);
      try {
        const res = await fetch('/api/trade-machine', {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ a, b }), signal: ctrl.signal,
        });
        const json = await res.json();
        if (!res.ok) { setVerdict(null); setError(json.error ?? 'Could not check that trade.'); return; }
        setError(null);
        setVerdict(json as TMVerdict);
        trackEvent('trade_machine_evaluated', { a: a.team, b: b.team, assets: a.players.length + a.picks.length + b.players.length + b.picks.length, legal: json.legal, both_accept: json.bothAccept });
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setError('Could not check that trade.');
      } finally {
        setChecking(false);
      }
    }, 250);
    return () => { clearTimeout(t); ctrl.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- query captures a and b
  }, [query, empty]);

  const setTeam = (which: 'a' | 'b', abbrev: string) => {
    const other = which === 'a' ? b.team : a.team;
    if (abbrev === other) {
      // Picking the other side's team swaps the two sides.
      const prevA = a, prevB = b;
      setA({ ...prevB }); setB({ ...prevA });
      return;
    }
    (which === 'a' ? setA : setB)({ team: abbrev, players: [], picks: [] });
  };
  const toggle = (which: 'a' | 'b', kind: 'players' | 'picks', id: string) => {
    const set = which === 'a' ? setA : setB;
    set(s => {
      const has = s[kind].includes(id);
      if (!has && s.players.length + s.picks.length >= MAX_ASSETS_PER_SIDE) return s;
      return { ...s, [kind]: has ? s[kind].filter(x => x !== id) : [...s[kind], id] };
    });
  };
  const reset = () => { setA(s => ({ ...s, players: [], picks: [] })); setB(s => ({ ...s, players: [], picks: [] })); };
  const copy = async () => {
    try { await navigator.clipboard.writeText(window.location.href); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked */ }
    trackEvent('trade_machine_link_copied', { a: a.team, b: b.team });
  };

  const ta = teamByAbbrev.get(a.team)!;
  const tb = teamByAbbrev.get(b.team)!;
  const vA = verdict?.teams.find(t => t.abbrev === a.team);
  const vB = verdict?.teams.find(t => t.abbrev === b.team);
  // In the game the trade goes through when it's legal and the OTHER front office says yes.
  const playable = (mine: 'a' | 'b') => !!verdict?.legal && !!(mine === 'a' ? vB?.accepts : vA?.accepts);

  return (
    <div>
      <div className="grid gap-4 lg:grid-cols-2">
        <SidePanel label="Team 1 sends" team={ta} side={a} teams={data.teams} onTeam={ab => setTeam('a', ab)} onToggle={(k, id) => toggle('a', k, id)} verdict={vA} />
        <SidePanel label="Team 2 sends" team={tb} side={b} teams={data.teams} onTeam={ab => setTeam('b', ab)} onToggle={(k, id) => toggle('b', k, id)} verdict={vB} />
      </div>

      <section className="mt-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-sm" aria-live="polite">
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <h2 className="text-xl font-black" style={{ fontFamily: 'var(--font-display)' }}>The verdict</h2>
          {checking && <span className="text-xs text-[var(--text-sec)]">Checking…</span>}
          <div className="ml-auto flex flex-wrap gap-2">
            {!empty && <button onClick={copy} className="rounded-lg px-3 py-1.5 text-sm font-semibold border border-[var(--border)] hover:border-[var(--accent)]">{copied ? 'Link copied ✓' : 'Copy link'}</button>}
            {!empty && <button onClick={reset} className="rounded-lg px-3 py-1.5 text-sm font-semibold text-[var(--text-sec)] hover:text-[var(--foreground)]">Clear</button>}
          </div>
        </div>

        {empty && <p className="text-[var(--text-sec)]">Click players and picks on either side to build a trade. The game checks salary matching and asks both front offices.</p>}
        {error && <p className="font-semibold text-red-600">{error}</p>}

        {verdict && !error && (
          <>
            <div className={`rounded-xl px-4 py-3 mb-4 font-bold ${verdict.bothAccept ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : !verdict.legal ? 'bg-red-50 text-red-800 border border-red-200' : 'bg-amber-50 text-amber-900 border border-amber-200'}`}>
              {verdict.bothAccept ? '✅ Both front offices would accept this trade.' : !verdict.legal ? '⛔ Salaries don’t match — this trade isn’t legal under the cap rules.' : `🤝 Legal, but ${[vA, vB].filter(v => v && !v.accepts).map(v => teamByAbbrev.get(v!.abbrev)?.name).join(' and ')} would say no.`}
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              {[{ t: ta, v: vA }, { t: tb, v: vB }].map(({ t, v }) => v && <VerdictCard key={t.abbrev} team={t} v={v} />)}
            </div>
            {verdict.warnings.length > 0 && (
              <ul className="mt-3 text-sm text-amber-800 list-disc pl-5">{verdict.warnings.map(w => <li key={w}>{w}</li>)}</ul>
            )}
          </>
        )}

        <div className="mt-5 grid gap-2 sm:grid-cols-2">
          {(['a', 'b'] as const).map(which => {
            const t = which === 'a' ? ta : tb;
            const ok = playable(which);
            return (
              <Link
                key={which}
                href={ok ? `/trade-machine/play?${query}&team=${t.abbrev.toLowerCase()}` : `/trade-machine/play?team=${t.abbrev.toLowerCase()}`}
                onClick={() => trackEvent('trade_machine_play_clicked', { team: t.abbrev, with_trade: ok, a: a.team, b: b.team })}
                className="flex items-center justify-center gap-2 rounded-xl px-4 py-3 font-bold shadow-sm hover:brightness-110"
                style={ok ? { background: 'var(--accent)', color: '#fff' } : { background: t.color, color: textOn(t.color) }}
              >
                {ok ? `Play this trade as the ${t.name} →` : `Play the season as the ${t.name} →`}
              </Link>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-[var(--text-sec)]">Free in your browser. Starts the real {data.seasonLabel} season in BS Hoops{verdict?.legal ? ', with the trade already made when the other team accepts it' : ''}.</p>
      </section>
    </div>
  );
}

function SidePanel({ label, team, side, teams, onTeam, onToggle, verdict }: {
  label: string; team: TMTeam; side: TMSide; teams: TMTeam[];
  onTeam: (abbrev: string) => void; onToggle: (kind: 'players' | 'picks', id: string) => void; verdict?: TMTeamVerdict;
}) {
  const count = side.players.length + side.picks.length;
  const sending = side.players.reduce((s, id) => s + (team.players.find(p => p.id === id)?.salary ?? 0), 0);
  return (
    <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden shadow-sm">
      <header className="px-4 py-3" style={{ background: team.color, color: textOn(team.color) }}>
        <div className="text-[11px] uppercase tracking-widest font-bold opacity-80">{label}</div>
        <div className="flex items-center gap-2 mt-1">
          <select
            aria-label={label}
            value={team.abbrev}
            onChange={e => onTeam(e.target.value)}
            className="flex-1 min-w-0 rounded-lg bg-white/20 px-2 py-1.5 text-lg font-black outline-none [&>option]:text-black"
            style={{ color: 'inherit' }}
          >
            {teams.map(t => <option key={t.abbrev} value={t.abbrev}>{t.city} {t.name}</option>)}
          </select>
          {verdict && (
            <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-black text-white ${verdict.accepts && verdict.salaryOk ? 'bg-emerald-500' : 'bg-red-500'}`}>
              {!verdict.salaryOk ? 'Salary ✕' : verdict.accepts ? 'Accepts' : 'Declines'}
            </span>
          )}
        </div>
        <div className="mt-1.5 text-xs font-semibold opacity-90">
          {team.record ? `${team.record} · ` : ''}{money(team.payroll)} payroll · {team.capTier}
        </div>
      </header>

      <div className="px-4 py-2 border-b border-[var(--border)] text-xs flex items-center justify-between bg-[var(--bg)]">
        <span className="font-semibold">{count ? `Sending ${count} asset${count === 1 ? '' : 's'}${sending ? ` · ${money(sending)} salary` : ''}` : 'Pick what this team sends'}</span>
        <span className="text-[var(--text-sec)]">max {MAX_ASSETS_PER_SIDE}</span>
      </div>

      <ul className="max-h-[420px] overflow-y-auto divide-y divide-[var(--border)]">
        {team.players.map(p => {
          const on = side.players.includes(p.id);
          return (
            <li key={p.id}>
              <button onClick={() => onToggle('players', p.id)} className={`w-full text-left px-4 py-2 flex items-center gap-3 transition-colors ${on ? 'bg-[color-mix(in_srgb,var(--accent)_12%,transparent)]' : 'hover:bg-[var(--bg)]'}`} aria-pressed={on}>
                <span className={`shrink-0 w-5 h-5 rounded-md border-2 flex items-center justify-center text-[11px] font-black ${on ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--border)]'}`}>{on ? '✓' : ''}</span>
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold truncate">{p.name}{p.injury && <span className="ml-1.5 text-[10px] font-bold text-red-600">INJ</span>}</span>
                  <span className="block text-xs text-[var(--text-sec)]">{p.pos} · {p.age} yrs · {money(p.salary)}{p.yearsLeft > 0 ? ` × ${p.yearsLeft}` : ''}</span>
                </span>
                <OvrPill ovr={p.ovr} pot={p.pot} />
              </button>
            </li>
          );
        })}
        {team.picks.map(k => {
          const on = side.picks.includes(k.id);
          return (
            <li key={k.id}>
              <button onClick={() => onToggle('picks', k.id)} className={`w-full text-left px-4 py-2 flex items-center gap-3 transition-colors ${on ? 'bg-[color-mix(in_srgb,var(--accent)_12%,transparent)]' : 'hover:bg-[var(--bg)]'}`} aria-pressed={on}>
                <span className={`shrink-0 w-5 h-5 rounded-md border-2 flex items-center justify-center text-[11px] font-black ${on ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--border)]'}`}>{on ? '✓' : ''}</span>
                <span className="flex-1 font-semibold">🎟️ {k.label}</span>
                <span className="text-[11px] font-bold text-[var(--text-sec)]">Pick</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function OvrPill({ ovr, pot }: { ovr: number; pot: number }) {
  const bg = ovr >= 85 ? '#7c3aed' : ovr >= 78 ? '#059669' : ovr >= 70 ? '#2563eb' : '#64748b';
  return (
    <span className="shrink-0 text-right">
      <span className="inline-block min-w-[2.25rem] rounded-md px-1.5 py-0.5 text-center text-sm font-black text-white tabular-nums" style={{ background: bg }}>{ovr}</span>
      {pot > ovr && <span className="block text-[10px] text-[var(--text-sec)] tabular-nums mt-0.5">pot {pot}</span>}
    </span>
  );
}

function VerdictCard({ team, v }: { team: TMTeam; v: TMTeamVerdict }) {
  const pct = v.maxSalaryIn > 0 ? Math.min(100, (v.salaryIn / v.maxSalaryIn) * 100) : 100;
  const net = v.valueIn - v.valueOut;
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4">
      <div className="flex items-center gap-2 mb-2">
        <span className="w-2.5 h-2.5 rounded-full" style={{ background: team.color }} />
        <span className="font-black">{team.city} {team.name}</span>
        <span className={`ml-auto rounded-full px-2 py-0.5 text-xs font-black text-white ${v.accepts && v.salaryOk ? 'bg-emerald-600' : 'bg-red-600'}`}>
          {!v.salaryOk ? 'Salary doesn’t match' : v.accepts ? 'Would accept' : 'Would decline'}
        </span>
      </div>
      <p className="text-sm text-[var(--text-sec)] mb-3">{v.reasoning}</p>
      <div className="text-xs font-semibold mb-1 flex justify-between">
        <span>Salary in {money(v.salaryIn)}</span>
        <span className="text-[var(--text-sec)]">allowed up to {money(v.maxSalaryIn)}</span>
      </div>
      <div className="h-2 rounded-full bg-[var(--border)] overflow-hidden mb-3">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: v.salaryOk ? '#059669' : '#dc2626' }} />
      </div>
      <dl className="grid grid-cols-3 gap-2 text-center text-xs">
        <div className="rounded-lg bg-[var(--surface)] p-2"><dt className="text-[var(--text-sec)]">Salary out</dt><dd className="font-black">{money(v.salaryOut)}</dd></div>
        <div className="rounded-lg bg-[var(--surface)] p-2"><dt className="text-[var(--text-sec)]">Value net</dt><dd className={`font-black ${net >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>{net >= 0 ? '+' : ''}{net.toLocaleString()}</dd></div>
        <div className="rounded-lg bg-[var(--surface)] p-2"><dt className="text-[var(--text-sec)]">After</dt><dd className="font-black">{v.capTierAfter}</dd></div>
      </dl>
    </div>
  );
}
