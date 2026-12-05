'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { trackEvent } from '@bs/core/analytics/track';
import { TeamLogo } from '@/components/ui/TeamLogo';
import {
  EMPTY_SIDE,
  MAX_ASSETS_PER_SIDE,
  encodeTradeQuery,
  evaluateTrade,
  findTeam,
  parseTradeQuery,
  pickEquivalent,
  pickLabel,
  pickValue,
  playerValueFor,
  recordLabel,
  salaryLabel,
  teamFullName,
  verdictLine,
  type Side,
  type TMData,
  type TMTeam,
  type Trade,
  type TradeResult,
} from '@/lib/tradeMachine/engine';

const POSITIONS = ['All', 'QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'LB', 'CB', 'S', 'K', 'P'];
type SideKey = 'a' | 'b';

/**
 * The interactive trade machine. `initialTeam` (a team page) seeds team A;
 * a share link in the address bar (?a=..&b=..&ag=..&bg=..) wins over it.
 */
export function TradeMachine({ initialTeam }: { initialTeam?: string }) {
  const [data, setData] = useState<TMData | null>(null);
  const [failed, setFailed] = useState(false);
  const [trade, setTrade] = useState<Trade>({ a: initialTeam ?? '', b: '', aGives: EMPTY_SIDE, bGives: EMPTY_SIDE });
  const [copied, setCopied] = useState(false);
  const lastTracked = useRef('');

  useEffect(() => {
    let live = true;
    fetch('/trade-machine/data.json')
      .then((res) => (res.ok ? (res.json() as Promise<TMData>) : Promise.reject(new Error(String(res.status)))))
      .then((loaded) => {
        if (!live) return;
        setData(loaded);
        const shared = parseTradeQuery(loaded, new URLSearchParams(window.location.search));
        if (shared) setTrade(shared);
      })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, []);

  const teamA = data ? findTeam(data, trade.a) : undefined;
  const teamB = data ? findTeam(data, trade.b) : undefined;
  const result = useMemo(() => (data && teamA && teamB ? evaluateTrade(data, trade) : null), [data, teamA, teamB, trade]);
  const query = teamA ? encodeTradeQuery(trade) : '';

  // Keep the address bar a working share link, without adding history entries.
  useEffect(() => {
    if (!data || !teamA) return;
    window.history.replaceState(null, '', `${window.location.pathname}?${query}`);
  }, [data, teamA, query]);

  // One event per distinct trade that reached a verdict.
  useEffect(() => {
    if (!result || result.verdict === 'empty' || result.verdict === 'one-sided') return;
    if (lastTracked.current === query) return;
    lastTracked.current = query;
    trackEvent('trade_machine_evaluated', { a: trade.a, b: trade.b, verdict: result.verdict });
  }, [result, query, trade.a, trade.b]);

  if (failed) {
    return <p className="border border-gray-300 bg-white p-4 text-sm text-gray-700">The trade machine could not load its rosters. Reload the page to try again.</p>;
  }
  if (!data) {
    return <div className="border border-gray-300 bg-white p-4 text-sm text-[var(--text-sec)]" role="status">Loading rosters…</div>;
  }

  const setTeam = (key: SideKey, abbrev: string) =>
    setTrade((t) => {
      // Picking the team that is already on the other side swaps the two, packages and all.
      if (abbrev && abbrev === (key === 'a' ? t.b : t.a)) return { a: t.b, b: t.a, aGives: t.bGives, bGives: t.aGives };
      return key === 'a' ? { ...t, a: abbrev, aGives: EMPTY_SIDE } : { ...t, b: abbrev, bGives: EMPTY_SIDE };
    });

  const toggle = (key: SideKey, kind: 'players' | 'picks', id: number) =>
    setTrade((t) => {
      const field = key === 'a' ? 'aGives' : 'bGives';
      const side: Side = t[field];
      const has = side[kind].includes(id);
      if (!has && side.players.length + side.picks.length >= MAX_ASSETS_PER_SIDE) return t;
      return { ...t, [field]: { ...side, [kind]: has ? side[kind].filter((x) => x !== id) : [...side[kind], id] } };
    });

  const share = async () => {
    const url = `${window.location.origin}${window.location.pathname}?${query}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
      trackEvent('trade_machine_share', { verdict: result?.verdict ?? null });
    } catch {
      window.prompt('Copy this link', url);
    }
  };

  return (
    <div>
      <div className="grid gap-4 lg:grid-cols-2">
        <TeamColumn data={data} sideKey="a" team={teamA} other={teamB} side={trade.aGives} onTeam={setTeam} onToggle={toggle} />
        <TeamColumn data={data} sideKey="b" team={teamB} other={teamA} side={trade.bGives} onTeam={setTeam} onToggle={toggle} />
      </div>

      <div className="mt-4" aria-live="polite">
        {result && teamA && teamB ? (
          <ResultCard
            data={data}
            result={result}
            copied={copied}
            onShare={share}
            onAddSuggestion={() => {
              const s = result.suggestion;
              if (!s) return;
              toggle(s.from.abbrev === teamA.abbrev ? 'a' : 'b', s.kind === 'pick' ? 'picks' : 'players', s.id);
              trackEvent('trade_machine_suggestion_added', { kind: s.kind });
            }}
          />
        ) : (
          <p className="border border-gray-300 bg-white p-4 text-sm text-gray-700">Pick two teams to start a trade.</p>
        )}
      </div>
    </div>
  );
}

function TeamColumn({
  data, sideKey, team, other, side, onTeam, onToggle,
}: {
  data: TMData;
  sideKey: SideKey;
  team: TMTeam | undefined;
  other: TMTeam | undefined;
  side: Side;
  onTeam: (key: SideKey, abbrev: string) => void;
  onToggle: (key: SideKey, kind: 'players' | 'picks', id: number) => void;
}) {
  const [pos, setPos] = useState('All');
  const [search, setSearch] = useState('');
  const full = side.players.length + side.picks.length >= MAX_ASSETS_PER_SIDE;
  const selectId = `tm-team-${sideKey}`;

  const players = useMemo(() => {
    if (!team) return [];
    const needle = search.trim().toLowerCase();
    return team.players.filter((p) => (pos === 'All' || p.pos === pos) && (!needle || p.name.toLowerCase().includes(needle)));
  }, [team, pos, search]);

  // What each player is worth to the team that would receive him.
  const valueTo = other ?? team;

  return (
    <section className="border border-gray-300 bg-white">
      <div className="flex items-center gap-3 border-b border-gray-300 px-3 py-2.5">
        {team && (
          <TeamLogo abbreviation={team.abbrev} primaryColor={team.colors[0] ?? '#334155'} secondaryColor={team.colors[1] ?? '#ffffff'} logoUrl={team.logo} logoOnWhite size="md" />
        )}
        <label htmlFor={selectId} className="sr-only">{sideKey === 'a' ? 'First team' : 'Second team'}</label>
        <select
          id={selectId}
          value={team?.abbrev ?? ''}
          onChange={(e) => onTeam(sideKey, e.target.value)}
          className="min-w-0 flex-1 border border-gray-300 bg-white px-2 py-1.5 text-sm font-semibold text-gray-900"
        >
          <option value="">{sideKey === 'a' ? 'Choose a team' : 'Choose a trade partner'}</option>
          {data.teams.map((t) => (
            <option key={t.abbrev} value={t.abbrev}>{teamFullName(t)} ({recordLabel(t)})</option>
          ))}
        </select>
      </div>

      {!team ? (
        <p className="px-3 py-6 text-sm text-[var(--text-sec)]">{sideKey === 'a' ? 'Choose the first team.' : 'Choose who they are trading with.'}</p>
      ) : (
        <>
          <div className="border-b border-gray-200 px-3 py-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-sec)]">
              {team.name} send {side.players.length + side.picks.length > 0 ? `(${side.players.length + side.picks.length})` : ''}
            </h3>
            {side.players.length + side.picks.length === 0 ? (
              <p className="mt-1 text-sm text-[var(--text-sec)]">Nothing yet. Add players or picks below.</p>
            ) : (
              <ul className="mt-1.5 flex flex-wrap gap-1.5">
                {side.players.map((id) => {
                  const p = team.players.find((x) => x.id === id);
                  return p ? <Chip key={`p${id}`} label={`${p.pos} ${p.name}`} onRemove={() => onToggle(sideKey, 'players', id)} /> : null;
                })}
                {side.picks.map((id) => {
                  const p = team.picks.find((x) => x.id === id);
                  return p ? <Chip key={`d${id}`} label={`Rd ${p.round}, #${p.overall}`} onRemove={() => onToggle(sideKey, 'picks', id)} /> : null;
                })}
              </ul>
            )}
            {full && <p className="mt-1.5 text-xs text-[var(--text-sec)]">That is the limit of {MAX_ASSETS_PER_SIDE} per side.</p>}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 px-3 py-2">
            <label className="sr-only" htmlFor={`${selectId}-pos`}>Position</label>
            <select id={`${selectId}-pos`} value={pos} onChange={(e) => setPos(e.target.value)} className="border border-gray-300 bg-white px-2 py-1 text-sm">
              {POSITIONS.map((p) => <option key={p} value={p}>{p === 'All' ? 'All positions' : p}</option>)}
            </select>
            <label className="sr-only" htmlFor={`${selectId}-search`}>Search players</label>
            <input
              id={`${selectId}-search`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search players"
              className="min-w-0 flex-1 border border-gray-300 px-2 py-1 text-sm"
            />
          </div>

          <div className="max-h-80 overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-gray-50 text-left text-xs text-[var(--text-sec)]">
                <tr>
                  <th className="px-3 py-1.5 font-medium">Player</th>
                  <th className="px-2 py-1.5 font-medium">Age</th>
                  <th className="px-2 py-1.5 font-medium">OVR</th>
                  <th className="hidden px-2 py-1.5 font-medium sm:table-cell">Contract</th>
                  <th className="px-2 py-1.5 text-right font-medium">Value</th>
                  <th className="px-3 py-1.5"><span className="sr-only">Add</span></th>
                </tr>
              </thead>
              <tbody>
                {players.map((p) => {
                  const selected = side.players.includes(p.id);
                  return (
                    <tr key={p.id} className={`border-t border-gray-100 ${selected ? 'bg-blue-50' : ''}`}>
                      <td className="px-3 py-1.5"><span className="text-xs font-semibold text-[var(--text-sec)]">{p.pos}</span> <span className="font-medium text-gray-900">{p.name}</span></td>
                      <td className="px-2 py-1.5 tabular-nums text-gray-700">{p.age}</td>
                      <td className="px-2 py-1.5 tabular-nums font-semibold text-gray-900">{p.ovr}</td>
                      <td className="hidden px-2 py-1.5 tabular-nums text-gray-700 sm:table-cell">{salaryLabel(p.salary)} · {p.yearsLeft}y</td>
                      <td className="px-2 py-1.5 text-right tabular-nums text-gray-700">{Math.round(valueTo ? playerValueFor(data, valueTo, p) : 0)}</td>
                      <td className="px-3 py-1.5 text-right">
                        <button
                          type="button"
                          onClick={() => onToggle(sideKey, 'players', p.id)}
                          disabled={!selected && full}
                          aria-pressed={selected}
                          aria-label={`${selected ? 'Remove' : 'Add'} ${p.name}`}
                          className="border border-gray-300 px-2 py-0.5 text-xs font-semibold text-gray-800 hover:border-blue-600 hover:text-blue-700 disabled:opacity-40"
                        >
                          {selected ? 'Remove' : 'Add'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {players.length === 0 && (
                  <tr><td colSpan={6} className="px-3 py-4 text-[var(--text-sec)]">No players match.</td></tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="border-t border-gray-300 px-3 py-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-sec)]">{data.draftYear} draft picks</h3>
            {team.picks.length === 0 ? (
              <p className="mt-1 text-sm text-[var(--text-sec)]">No picks.</p>
            ) : (
              <ul className="mt-1.5 flex flex-wrap gap-1.5">
                {team.picks.map((pk) => {
                  const selected = side.picks.includes(pk.id);
                  return (
                    <li key={pk.id}>
                      <button
                        type="button"
                        onClick={() => onToggle(sideKey, 'picks', pk.id)}
                        disabled={!selected && full}
                        aria-pressed={selected}
                        title={`${pickLabel(pk, data.draftYear, team)} · value ${pickValue(pk)}`}
                        className={`border px-2 py-1 text-xs font-medium tabular-nums disabled:opacity-40 ${selected ? 'border-blue-600 bg-blue-50 text-blue-800' : 'border-gray-300 text-gray-800 hover:border-blue-600'}`}
                      >
                        Rd {pk.round} · #{pk.overall}{pk.from !== team.abbrev ? ` (${pk.from})` : ''}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function Chip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <li className="inline-flex items-center gap-1 border border-blue-600 bg-blue-50 py-0.5 pl-2 pr-1 text-xs font-medium text-blue-900">
      {label}
      <button type="button" onClick={onRemove} aria-label={`Remove ${label}`} className="px-1 text-blue-700 hover:text-blue-900">×</button>
    </li>
  );
}

function ResultCard({
  data, result, copied, onShare, onAddSuggestion,
}: {
  data: TMData;
  result: TradeResult;
  copied: boolean;
  onShare: () => void;
  onAddSuggestion: () => void;
}) {
  const judged = result.verdict !== 'empty' && result.verdict !== 'one-sided';
  const tone = result.verdict === 'fair' ? 'border-green-700' : judged ? 'border-red-700' : 'border-gray-300';
  const lead = result.verdict === 'fair' ? result.a.team : !result.a.accepts ? result.a.team : result.b.team;

  return (
    <section className={`border-2 bg-white ${tone}`}>
      <div className="px-4 py-3">
        <h2 className="text-lg font-bold text-gray-900">
          {result.verdict === 'fair' ? 'Trade accepted' : judged ? 'Trade rejected' : 'Build the trade'}
        </h2>
        <p className="mt-0.5 text-sm text-gray-700">{verdictLine(result)}</p>
        {result.suggestion && (
          <p className="mt-2 text-sm text-gray-900">
            To get it done, the {result.suggestion.from.name} add {result.suggestion.kind === 'pick' ? 'their ' : ''}
            <span className="font-semibold">{result.suggestion.label}</span>.{' '}
            <button type="button" onClick={onAddSuggestion} className="font-semibold text-blue-700 underline">Add it</button>
          </p>
        )}
        {judged && !result.suggestion && result.verdict !== 'fair' && result.verdict !== 'both-decline' && (
          <p className="mt-2 text-sm text-gray-700">No single player or pick closes the gap. Take something off the other side.</p>
        )}
      </div>

      {judged && (
        <div className="grid border-t border-gray-300 sm:grid-cols-2">
          {[result.a, result.b].map((s, i) => (
            <div key={s.team.abbrev} className={`px-4 py-3 ${i === 1 ? 'border-t border-gray-300 sm:border-l sm:border-t-0' : ''}`}>
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold text-gray-900">{teamFullName(s.team)}</h3>
                <span className={`text-sm font-bold ${s.accepts ? 'text-green-700' : 'text-red-700'}`}>{s.accepts ? 'Yes' : 'No'} · {s.grade}</span>
              </div>
              <dl className="mt-1.5 grid grid-cols-2 gap-x-4 text-sm">
                <dt className="text-[var(--text-sec)]">Gets</dt>
                <dd className="text-right tabular-nums text-gray-900">{Math.round(s.gets)} <span className="text-xs text-[var(--text-sec)]">({pickEquivalent(s.gets, data.teams.length)})</span></dd>
                <dt className="text-[var(--text-sec)]">Gives up</dt>
                <dd className="text-right tabular-nums text-gray-900">{Math.round(s.gives)} <span className="text-xs text-[var(--text-sec)]">({pickEquivalent(s.gives, data.teams.length)})</span></dd>
              </dl>
            </div>
          ))}
        </div>
      )}

      {judged && (
        <div className="flex flex-wrap items-center gap-3 border-t border-gray-300 px-4 py-3">
          <button type="button" onClick={onShare} className="border border-gray-400 px-3 py-1.5 text-sm font-semibold text-gray-900 hover:border-blue-600 hover:text-blue-700">
            {copied ? 'Link copied' : 'Copy link to this trade'}
          </button>
          <Link
            href={`/?team=${lead.abbrev}`}
            prefetch={false}
            onClick={() => trackEvent('trade_machine_cta_click', { team: lead.abbrev, verdict: result.verdict })}
            className="bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Run the {lead.name} yourself →
          </Link>
          <span className="text-xs text-[var(--text-sec)]">Free, no login. Make this trade and play out the season.</span>
        </div>
      )}
    </section>
  );
}
