'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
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
  type SideResult,
  type TMData,
  type TMPick,
  type TMPlayer,
  type TMTeam,
  type Trade,
  type TradeResult,
} from '@/lib/tradeMachine/engine';

const POSITIONS = ['All', 'QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'LB', 'CB', 'S', 'K', 'P'];
type SideKey = 'a' | 'b';

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

/** White or near-black, whichever reads better on a team colour. */
function textOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.55 ? '#111827' : '#ffffff';
}

const teamColor = (t: TMTeam | undefined) => t?.colors[0] ?? '#334155';

function ovrTone(ovr: number): string {
  if (ovr >= 85) return 'bg-emerald-600 text-white';
  if (ovr >= 75) return 'bg-blue-600 text-white';
  if (ovr >= 65) return 'bg-slate-200 text-slate-800';
  return 'bg-slate-100 text-slate-500';
}

/** Where "play this" sends a team: straight into a league, with the trade when both sides took it. */
function playHref(team: TMTeam, query: string, withTrade: boolean): string {
  return withTrade ? `/trade-machine/play?team=${team.abbrev.toLowerCase()}&${query}` : `/trade-machine/play?team=${team.abbrev.toLowerCase()}`;
}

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
    return <p className="rounded-xl border border-gray-200 bg-white p-5 text-sm text-gray-700 shadow-sm">The trade machine could not load its rosters. Reload the page to try again.</p>;
  }
  if (!data) {
    return (
      <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm" role="status">
        <span className="sr-only">Loading rosters…</span>
        <div className="h-5 w-48 animate-pulse rounded bg-gray-200" />
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="h-72 animate-pulse rounded-lg bg-gray-100" />
          <div className="h-72 animate-pulse rounded-lg bg-gray-100" />
        </div>
      </div>
    );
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
    <div className="space-y-4">
      <Summary
        data={data}
        teamA={teamA}
        teamB={teamB}
        trade={trade}
        result={result}
        query={query}
        copied={copied}
        onShare={share}
        onRemove={toggle}
        onAddSuggestion={() => {
          const s = result?.suggestion;
          if (!s || !teamA) return;
          toggle(s.from.abbrev === teamA.abbrev ? 'a' : 'b', s.kind === 'pick' ? 'picks' : 'players', s.id);
          trackEvent('trade_machine_suggestion_added', { kind: s.kind });
        }}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <TeamColumn data={data} sideKey="a" team={teamA} other={teamB} side={trade.aGives} onTeam={setTeam} onToggle={toggle} />
        <TeamColumn data={data} sideKey="b" team={teamB} other={teamA} side={trade.bGives} onTeam={setTeam} onToggle={toggle} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The deal: what each team gets, the verdict, and what to do next
// ---------------------------------------------------------------------------

function Summary({
  data, teamA, teamB, trade, result, query, copied, onShare, onRemove, onAddSuggestion,
}: {
  data: TMData;
  teamA: TMTeam | undefined;
  teamB: TMTeam | undefined;
  trade: Trade;
  result: TradeResult | null;
  query: string;
  copied: boolean;
  onShare: () => void;
  onRemove: (key: SideKey, kind: 'players' | 'picks', id: number) => void;
  onAddSuggestion: () => void;
}) {
  if (!teamA || !teamB || !result) {
    return (
      <section className="rounded-xl border border-dashed border-gray-300 bg-white px-5 py-6 text-center shadow-sm">
        <p className="text-base font-semibold text-gray-900">{teamA ? 'Now choose a trade partner' : 'Choose two teams to start'}</p>
        <p className="mt-1 text-sm text-[var(--text-sec)]">Add players and picks from each roster below. The verdict updates as you build.</p>
      </section>
    );
  }

  const judged = result.verdict !== 'empty' && result.verdict !== 'one-sided';
  const accepted = result.verdict === 'fair';
  const banner = accepted
    ? { wrap: 'bg-emerald-600 text-white', icon: '✓', title: 'Trade accepted' }
    : judged
      ? { wrap: 'bg-red-600 text-white', icon: '✕', title: 'Trade rejected' }
      : { wrap: 'bg-slate-100 text-slate-800', icon: '⇄', title: 'Build the trade' };

  return (
    <section className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm" aria-live="polite">
      <div className={`flex items-center gap-3 px-5 py-3 ${banner.wrap}`}>
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/20 text-sm font-bold" aria-hidden="true">{banner.icon}</span>
        <div className="min-w-0">
          <h2 className="text-base font-bold leading-tight">{banner.title}</h2>
          <p className="text-sm leading-snug opacity-90">{verdictLine(result)}</p>
        </div>
      </div>

      <div className="grid divide-y divide-gray-200 md:grid-cols-2 md:divide-x md:divide-y-0">
        <GetsPanel data={data} side={result.a} sender={teamB} sent={trade.bGives} judged={judged} onRemove={(kind, id) => onRemove('b', kind, id)} />
        <GetsPanel data={data} side={result.b} sender={teamA} sent={trade.aGives} judged={judged} onRemove={(kind, id) => onRemove('a', kind, id)} />
      </div>

      {result.suggestion && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-gray-200 bg-amber-50 px-5 py-3 text-sm text-amber-950">
          <span>
            <span className="font-semibold">To get it done:</span> the {result.suggestion.from.name} add {result.suggestion.kind === 'pick' ? 'their ' : ''}
            <span className="font-semibold">{result.suggestion.label}</span>.
          </span>
          <button type="button" onClick={onAddSuggestion} className="rounded-md bg-amber-900 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-800">
            Add it
          </button>
        </div>
      )}
      {judged && !accepted && !result.suggestion && result.verdict !== 'both-decline' && (
        <p className="border-t border-gray-200 bg-amber-50 px-5 py-3 text-sm text-amber-950">
          No single player or pick closes the gap. Take something off the other side.
        </p>
      )}

      {judged && (
        <div className="flex flex-wrap items-center gap-3 border-t border-gray-200 bg-gray-50 px-5 py-3">
          {accepted ? (
            <>
              <span className="text-sm font-semibold text-gray-900">Play it out:</span>
              {[teamA, teamB].map((t) => (
                <a
                  key={t.abbrev}
                  href={playHref(t, query, true)}
                  onClick={() => trackEvent('trade_machine_cta_click', { team: t.abbrev, verdict: result.verdict })}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
                >
                  Run the {t.name} with this trade →
                </a>
              ))}
            </>
          ) : (
            <a
              href={playHref(result.a.accepts ? teamB : teamA, query, false)}
              onClick={() => trackEvent('trade_machine_cta_click', { team: (result.a.accepts ? teamB : teamA).abbrev, verdict: result.verdict })}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
            >
              Run the {(result.a.accepts ? teamB : teamA).name} yourself →
            </a>
          )}
          <button type="button" onClick={onShare} className="rounded-lg border border-gray-300 bg-white px-3.5 py-2 text-sm font-semibold text-gray-800 hover:border-gray-400">
            {copied ? 'Link copied ✓' : 'Copy link'}
          </button>
          <span className="text-xs text-[var(--text-sec)]">Free, no login.</span>
        </div>
      )}
    </section>
  );
}

/** One team's half of the summary: what it receives, what that is worth to it, and its answer. */
function GetsPanel({
  data, side, sender, sent, judged, onRemove,
}: {
  data: TMData;
  side: SideResult;
  sender: TMTeam;
  sent: Side;
  judged: boolean;
  onRemove: (kind: 'players' | 'picks', id: number) => void;
}) {
  const team = side.team;
  const players = sent.players.map((id) => sender.players.find((p) => p.id === id)).filter((p): p is TMPlayer => !!p);
  const picks = sent.picks.map((id) => sender.picks.find((p) => p.id === id)).filter((p): p is TMPick => !!p);
  const scale = Math.max(side.gets, side.gives, 1);

  return (
    <div className="px-5 py-4">
      <div className="flex items-center gap-3">
        <TeamLogo abbreviation={team.abbrev} primaryColor={teamColor(team)} secondaryColor={team.colors[1] ?? '#ffffff'} logoUrl={team.logo} logoOnWhite size="md" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-bold text-gray-900">{team.name} get</h3>
          <p className="text-xs text-[var(--text-sec)]">from the {sender.name}</p>
        </div>
        {judged && (
          <div className="text-right">
            <span className={`inline-flex h-9 min-w-9 items-center justify-center rounded-full px-2 text-sm font-bold ${side.accepts ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>
              {side.grade}
            </span>
            <p className={`mt-0.5 text-[11px] font-semibold uppercase tracking-wide ${side.accepts ? 'text-emerald-700' : 'text-red-700'}`}>{side.accepts ? 'Says yes' : 'Says no'}</p>
          </div>
        )}
      </div>

      {players.length + picks.length === 0 ? (
        <p className="mt-3 rounded-lg bg-gray-50 px-3 py-3 text-sm text-[var(--text-sec)]">Nothing yet. Add from the {sender.name} roster below.</p>
      ) : (
        <ul className="mt-3 space-y-1.5">
          {players.map((p) => (
            <AssetRow key={`p${p.id}`} tag={p.pos} label={p.name} detail={`${p.ovr} OVR · age ${p.age}`} value={playerValueFor(data, team, p)} onRemove={() => onRemove('players', p.id)} />
          ))}
          {picks.map((pk) => (
            <AssetRow key={`d${pk.id}`} tag={`R${pk.round}`} label={pickLabel(pk, data.draftYear, sender)} detail="" value={pickValue(pk)} onRemove={() => onRemove('picks', pk.id)} />
          ))}
        </ul>
      )}

      {judged && (
        <dl className="mt-3 space-y-1.5 text-xs">
          <Meter label="Gets" value={side.gets} scale={scale} tone="bg-emerald-500" note={pickEquivalent(side.gets, data.teams.length)} />
          <Meter label="Gives up" value={side.gives} scale={scale} tone="bg-slate-400" note={pickEquivalent(side.gives, data.teams.length)} />
        </dl>
      )}
    </div>
  );
}

function AssetRow({ tag, label, detail, value, onRemove }: { tag: string; label: string; detail: string; value: number; onRemove: () => void }) {
  return (
    <li className="flex items-center gap-2.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5">
      <span className="inline-flex w-9 shrink-0 justify-center rounded bg-slate-100 py-0.5 text-[11px] font-bold text-slate-700">{tag}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-gray-900">{label}</span>
        {detail && <span className="block text-xs text-[var(--text-sec)]">{detail}</span>}
      </span>
      <span className="text-sm font-semibold tabular-nums text-gray-700">{fmt(value)}</span>
      <button type="button" onClick={onRemove} aria-label={`Remove ${label}`} className="rounded px-1 text-base leading-none text-gray-400 hover:bg-gray-100 hover:text-gray-700">×</button>
    </li>
  );
}

function Meter({ label, value, scale, tone, note }: { label: string; value: number; scale: number; tone: string; note: string }) {
  return (
    <div className="flex items-center gap-2">
      <dt className="w-14 shrink-0 text-[var(--text-sec)]">{label}</dt>
      <dd className="flex min-w-0 flex-1 items-center gap-2">
        <span className="h-2 flex-1 overflow-hidden rounded-full bg-gray-100">
          <span className={`block h-full rounded-full ${tone}`} style={{ width: `${Math.max(2, (value / scale) * 100)}%` }} />
        </span>
        <span className="w-12 shrink-0 text-right font-semibold tabular-nums text-gray-900">{fmt(value)}</span>
        <span className="hidden w-36 shrink-0 truncate text-[var(--text-sec)] sm:block">{note}</span>
      </dd>
    </div>
  );
}

// ---------------------------------------------------------------------------
// A roster to pick from
// ---------------------------------------------------------------------------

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
  const count = side.players.length + side.picks.length;
  const full = count >= MAX_ASSETS_PER_SIDE;
  const selectId = `tm-team-${sideKey}`;
  const color = teamColor(team);
  const onColor = textOn(color);

  const players = useMemo(() => {
    if (!team) return [];
    const needle = search.trim().toLowerCase();
    return team.players.filter((p) => (pos === 'All' || p.pos === pos) && (!needle || p.name.toLowerCase().includes(needle)));
  }, [team, pos, search]);

  // What each player is worth to the team that would receive him.
  const valueTo = other ?? team;

  return (
    <section className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
      <div className="flex items-center gap-3 px-4 py-3" style={{ backgroundColor: team ? color : '#f1f5f9', color: team ? onColor : '#0f172a' }}>
        {team && (
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white shadow-sm">
            <TeamLogo abbreviation={team.abbrev} primaryColor={color} secondaryColor={team.colors[1] ?? '#ffffff'} logoUrl={team.logo} logoOnWhite size="md" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <label htmlFor={selectId} className="block text-[11px] font-semibold uppercase tracking-wider opacity-80">
            {sideKey === 'a' ? 'Team one' : 'Team two'}{team ? ` · ${recordLabel(team)}` : ''}
          </label>
          <select
            id={selectId}
            value={team?.abbrev ?? ''}
            onChange={(e) => onTeam(sideKey, e.target.value)}
            className="mt-0.5 w-full rounded-md border border-black/10 bg-white px-2 py-1.5 text-sm font-semibold text-gray-900 shadow-sm"
          >
            <option value="">{sideKey === 'a' ? 'Choose a team' : 'Choose a trade partner'}</option>
            {data.teams.map((t) => (
              <option key={t.abbrev} value={t.abbrev}>{teamFullName(t)} ({recordLabel(t)})</option>
            ))}
          </select>
        </div>
      </div>

      {!team ? (
        <p className="px-4 py-10 text-center text-sm text-[var(--text-sec)]">{sideKey === 'a' ? 'Choose the first team.' : 'Choose who they are trading with.'}</p>
      ) : (
        <>
          <div className="space-y-2 border-b border-gray-200 px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-gray-900">Add to what the {team.name} send</h3>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${full ? 'bg-amber-100 text-amber-900' : 'bg-gray-100 text-gray-700'}`}>
                {count} / {MAX_ASSETS_PER_SIDE}
              </span>
            </div>
            <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-0.5" role="group" aria-label="Filter by position">
              {POSITIONS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPos(p)}
                  aria-pressed={pos === p}
                  className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${pos === p ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}
                >
                  {p}
                </button>
              ))}
            </div>
            <label className="sr-only" htmlFor={`${selectId}-search`}>Search players</label>
            <input
              id={`${selectId}-search`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search the ${team.name}`}
              className="w-full rounded-lg border border-gray-300 px-3 py-1.5 text-sm placeholder:text-gray-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
          </div>

          <div className="max-h-[22rem] overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-gray-50 text-left text-[11px] uppercase tracking-wide text-[var(--text-sec)] shadow-[0_1px_0_0_rgb(229_231_235)]">
                <tr>
                  <th className="py-2 pl-4 pr-2 font-semibold">Player</th>
                  <th className="px-2 py-2 font-semibold">Age</th>
                  <th className="px-2 py-2 font-semibold">OVR</th>
                  <th className="hidden px-2 py-2 font-semibold sm:table-cell">Contract</th>
                  <th className="px-2 py-2 text-right font-semibold" title={valueTo ? `Trade value to the ${valueTo.name}` : undefined}>Value</th>
                  <th className="py-2 pl-2 pr-4"><span className="sr-only">Add</span></th>
                </tr>
              </thead>
              <tbody>
                {players.map((p) => {
                  const selected = side.players.includes(p.id);
                  return (
                    <tr key={p.id} className={`border-t border-gray-100 ${selected ? 'bg-blue-50' : 'hover:bg-gray-50'}`}>
                      <td className="py-2 pl-4 pr-2">
                        <span className="mr-2 inline-flex w-8 justify-center rounded bg-slate-100 py-0.5 text-[11px] font-bold text-slate-700">{p.pos}</span>
                        <span className="font-semibold text-gray-900">{p.name}</span>
                      </td>
                      <td className="px-2 py-2 tabular-nums text-gray-600">{p.age}</td>
                      <td className="px-2 py-2">
                        <span className={`inline-flex w-8 justify-center rounded py-0.5 text-xs font-bold tabular-nums ${ovrTone(p.ovr)}`}>{p.ovr}</span>
                      </td>
                      <td className="hidden whitespace-nowrap px-2 py-2 tabular-nums text-gray-600 sm:table-cell">{salaryLabel(p.salary)} · {p.yearsLeft}y</td>
                      <td className="px-2 py-2 text-right font-semibold tabular-nums text-gray-800">{fmt(valueTo ? playerValueFor(data, valueTo, p) : 0)}</td>
                      <td className="py-2 pl-2 pr-4 text-right">
                        <button
                          type="button"
                          onClick={() => onToggle(sideKey, 'players', p.id)}
                          disabled={!selected && full}
                          aria-pressed={selected}
                          aria-label={`${selected ? 'Remove' : 'Add'} ${p.name}`}
                          className={`w-[4.5rem] rounded-md px-2 py-1 text-xs font-semibold disabled:opacity-40 ${selected ? 'bg-blue-600 text-white hover:bg-blue-700' : 'border border-gray-300 bg-white text-gray-800 hover:border-blue-500 hover:text-blue-700'}`}
                        >
                          {selected ? 'Added ✓' : 'Add'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {players.length === 0 && (
                  <tr><td colSpan={6} className="px-4 py-6 text-center text-[var(--text-sec)]">No players match.</td></tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="border-t border-gray-200 bg-gray-50 px-4 py-3">
            <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-sec)]">{data.draftYear} draft picks</h3>
            {team.picks.length === 0 ? (
              <p className="mt-1 text-sm text-[var(--text-sec)]">No picks.</p>
            ) : (
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {team.picks.map((pk) => {
                  const selected = side.picks.includes(pk.id);
                  return (
                    <li key={pk.id}>
                      <button
                        type="button"
                        onClick={() => onToggle(sideKey, 'picks', pk.id)}
                        disabled={!selected && full}
                        aria-pressed={selected}
                        title={`${pickLabel(pk, data.draftYear, team)} · value ${fmt(pickValue(pk))}`}
                        className={`rounded-lg border px-2.5 py-1 text-left text-xs tabular-nums disabled:opacity-40 ${selected ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-300 bg-white text-gray-800 hover:border-blue-500'}`}
                      >
                        <span className="font-bold">Rd {pk.round}</span> <span className={selected ? 'opacity-90' : 'text-gray-500'}>#{pk.overall}{pk.from !== team.abbrev ? ` via ${pk.from}` : ''}</span>
                        <span className={`ml-1.5 font-semibold ${selected ? '' : 'text-gray-700'}`}>{fmt(pickValue(pk))}</span>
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
