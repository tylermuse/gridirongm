'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useLeagueOrHydrate } from '@/lib/store/useLeagueOrHydrate';
import { useLeagueStore } from '@/lib/store/leagueStore';
import { isGodMode, AWARD_OVERRIDE_KEYS, type AwardOverrideKey } from '@/lib/godMode/godMode';
import { Modal } from '@/components/modals/Modal';
import { Button } from '@/components/ui/Button';
import { TeamLogo } from '@/components/ui/TeamLogo';
import { PlayerAvatar } from '@/components/ui/PlayerAvatar';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { Skeleton, SkeletonList } from '@/components/ui/Skeleton';
import { RankingsTabs } from '@/components/awards/RankingsTabs';
import { PlayerModal } from '@/components/modals/PlayerModal';
import { computeSeasonAwards, computeHonors, type SeasonAwards, type SeasonHonors, type AllLeagueTeam } from '@/lib/awards';
import { getBracket } from '@/lib/playoffs';
import { buildOwnerMessage } from '@/lib/owner/ownerMessage';
import { OwnerMessageCard } from '@/components/owner/OwnerMessageCard';
import { perGame, emptyBasketballStats, type BasketballPlayer, type BasketballTeam } from '@bs/sport-basketball';
import type { AwardResult } from '@bs/sport-basketball';
import { avatarPhoto } from '@/lib/portraits/portraitPool';

/**
 * /awards — season-end ceremony (Phase 2D-2).
 *
 * Seven trophies, each a card with the winner's avatar, team, season stat line,
 * and finalists. Unlocks once the playoffs crown a champion (Finals MVP needs
 * it). Everything is computed lazily from box scores via computeSeasonAwards.
 */

interface AwardDef {
  key: keyof SeasonAwards['winners'];
  label: string;
  emoji: string;
  stats: 'season' | 'finals' | 'none';
  defensive?: boolean;
  coach?: boolean;
}

const AWARDS: AwardDef[] = [
  { key: 'mvp', label: 'Most Valuable Player', emoji: '🏆', stats: 'season' },
  { key: 'finalsMvp', label: 'Finals MVP', emoji: '👑', stats: 'finals' },
  { key: 'dpoy', label: 'Defensive Player of the Year', emoji: '🛡️', stats: 'season', defensive: true },
  { key: 'roy', label: 'Rookie of the Year', emoji: '🌟', stats: 'season' },
  { key: 'sixthMan', label: 'Sixth Man of the Year', emoji: '🔥', stats: 'season' },
  { key: 'mip', label: 'Most Improved Player', emoji: '📈', stats: 'season' },
  { key: 'coy', label: 'Coach of the Year', emoji: '🎯', stats: 'none', coach: true },
];

const NOT_AWARDED_REASON: Partial<Record<AwardDef['key'], string>> = {
  mip: 'Needs prior-season stats — awarded from next season on.',
  roy: 'No qualifying rookie this season.',
  finalsMvp: 'Awarded once the Finals are decided.',
};

export default function AwardsPage() {
  const { league, loading, error } = useLeagueOrHydrate();
  const [modalPlayerId, setModalPlayerId] = useState<string | null>(null);
  // God Mode: which award's winner is being re-picked (null = picker closed).
  const [pickingAward, setPickingAward] = useState<AwardOverrideKey | null>(null);
  const godSetAwardWinner = useLeagueStore(s => s.godSetAwardWinner);

  const awards = useMemo<SeasonAwards | null>(
    () => (league ? computeSeasonAwards(league) : null),
    [league],
  );
  const honors = useMemo<SeasonHonors | null>(
    () => (league ? computeHonors(league) : null),
    [league],
  );
  // FEAT-4: pure, deterministic per (team, season) — buildOwnerMessage returns
  // null when there's no user team (spectator save), so the renderer can just
  // null-check it once below.
  const ownerMessage = useMemo(
    () => (league ? buildOwnerMessage(league, league.currentSeason) : null),
    [league],
  );
  const teamById = useMemo(() => {
    const m = new Map<string, BasketballTeam>();
    if (league) for (const t of league.teams) m.set(t.id, t as BasketballTeam);
    return m;
  }, [league]);

  if (loading) return <Loading />;
  if (!league) return <NotFound message={error ?? 'No league loaded.'} />;

  const bracket = getBracket(league);
  const playerById = league.players as Record<string, BasketballPlayer>;
  const godMode = isGodMode(league);
  const onChangeWinner = godMode ? setPickingAward : undefined;
  const pickingDef = pickingAward ? AWARDS.find(d => d.key === pickingAward) ?? null : null;

  return (
    <main className="max-w-6xl mx-auto p-3 sm:p-5 md:p-8">
      <RankingsTabs />
      {/* STYLE-4: the Live Award Race link only makes sense while a race is
          still on. Once the playoffs have crowned a champion (bracket.complete)
          the season is over and the trophies are final — drop the link so it
          doesn't dangle as a stale CTA on the awards ceremony page. */}
      <PageHeader
        title="Awards"
        subtitle={`Season ${league.currentSeason}`}
        right={!bracket?.complete ? (
          <Link href="/award-race" className="text-sm font-semibold hover:underline" style={{ color: 'var(--accent)' }}>📊 Live Award Race →</Link>
        ) : undefined}
        className="mb-6"
      />

      {!awards || !league.games.some(g => g.status === 'played') ? (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          <EmptyState
            icon="🏆"
            title="The race hasn't started"
            message="Sim some games — the live award race fills in as players stack up numbers, and the trophies (plus Finals MVP) are handed out once a champion is crowned."
            action={undefined}
          />
        </div>
      ) : !bracket?.complete ? (
        <>
          <div className="mb-4 rounded-lg border px-4 py-2.5 text-sm" style={{ borderColor: 'var(--accent)', background: 'color-mix(in srgb, var(--accent) 8%, transparent)' }}>
            🏁 <b>Award Race</b> — live leaders, updating as you sim. Finals MVP and the ceremony unlock once a champion is crowned.
          </div>
          {/* grid-cols-1: without an explicit column the phone layout's one
              implicit track is as wide as the widest card's unwrapped
              "Finalists: …" line, so every card ran off the right edge of a
              narrow phone instead of truncating. */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {AWARDS.filter(def => def.key !== 'finalsMvp').map(def => (
              <AwardCard
                key={def.key}
                def={def}
                winner={awards.winners[def.key]}
                awards={awards}
                league={league}
                teamById={teamById}
                playerById={playerById}
                onPlayerClick={setModalPlayerId}
                onChangeWinner={onChangeWinner}
              />
            ))}
          </div>
        </>
      ) : (
        <>
          {/* FEAT-4: owner message kicks the ceremony off — a note from the
              user team's owner reacting to the season just played, with a
              marching order for the offseason. Tone is keyed to playoff
              result + win delta + job-security tier; only renders when the
              user actually has a team (skipped during a spectator save). */}
          {ownerMessage && <OwnerMessageCard message={ownerMessage} />}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {AWARDS.map(def => (
              <AwardCard
                key={def.key}
                def={def}
                winner={awards.winners[def.key]}
                awards={awards}
                league={league}
                teamById={teamById}
                playerById={playerById}
                onPlayerClick={setModalPlayerId}
                onChangeWinner={onChangeWinner}
              />
            ))}
          </div>

          {honors && (
            <>
              <AllLeagueSection title="All-League" teams={honors.allNBA} teamById={teamById} onPlayerClick={setModalPlayerId} userTeamId={league.userTeamId} />
              <AllLeagueSection title="All-Defensive" teams={honors.allDefensive} teamById={teamById} onPlayerClick={setModalPlayerId} userTeamId={league.userTeamId} />
              <AllLeagueSection title="All-Rookie" teams={honors.allRookie} teamById={teamById} onPlayerClick={setModalPlayerId} userTeamId={league.userTeamId} />

              {honors.retirements.length > 0 && (
                <section className="mt-8">
                  <h2 className="text-lg font-bold mb-3">🎩 Retiring this offseason ({honors.retirements.length})</h2>
                  <div className="rounded-xl border bg-[var(--surface)] overflow-hidden" style={{ borderColor: 'var(--border)' }}>
                    {honors.retirements.map(r => {
                      const team = r.teamId ? teamById.get(r.teamId) : null;
                      const isUser = !!league.userTeamId && r.teamId === league.userTeamId;
                      return (
                        <button
                          key={r.playerId}
                          onClick={() => setModalPlayerId(r.playerId)}
                          className="w-full flex items-center gap-2 px-4 py-2 border-t first:border-t-0 text-left text-sm hover:bg-[var(--surface-2)]"
                          style={{ borderColor: 'var(--border)', background: isUser ? 'color-mix(in srgb, var(--accent) 10%, transparent)' : undefined }}
                        >
                          <span className="w-7 text-xs font-mono text-[var(--text-sec)]">{r.position}</span>
                          <span className="font-semibold truncate flex-1">{r.name}</span>
                          {isUser && <span className="text-[10px] font-black" style={{ color: 'var(--accent)' }}>YOU</span>}
                          {team && <TeamLogo abbreviation={team.abbreviation} primaryColor={team.primaryColor} secondaryColor={team.secondaryColor} size="xs" />}
                          <span className="text-xs text-[var(--text-sec)] tabular-nums">{r.overall} OVR · age {r.age}</span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          )}
        </>
      )}

      <PlayerModal playerId={modalPlayerId} onClose={() => setModalPlayerId(null)} />
      {godMode && awards && pickingAward && pickingDef && (
        <WinnerPicker
          def={pickingDef}
          awards={awards}
          current={awards.winners[pickingAward]}
          isOverride={awards.overridden.includes(pickingAward)}
          playerById={playerById}
          teamById={teamById}
          onClose={() => setPickingAward(null)}
          onPick={async playerId => { await godSetAwardWinner(pickingAward, playerId); setPickingAward(null); }}
        />
      )}
    </main>
  );
}

// ===========================================================================
// Cards
// ===========================================================================

function AwardCard({
  def, winner, awards, league, teamById, playerById, onPlayerClick, onChangeWinner,
}: {
  def: AwardDef;
  winner: AwardResult | null;
  awards: SeasonAwards;
  league: ReturnType<typeof useLeagueOrHydrate>['league'];
  teamById: Map<string, BasketballTeam>;
  playerById: Record<string, BasketballPlayer>;
  onPlayerClick: (id: string) => void;
  /** Set only with God Mode on: opens the change-winner picker for an award. */
  onChangeWinner?: (award: AwardOverrideKey) => void;
}) {
  // God Mode footer: re-pick the winner of a player award.
  const overrideKey = (AWARD_OVERRIDE_KEYS as readonly string[]).includes(def.key) ? def.key as AwardOverrideKey : null;
  const isOverride = !!overrideKey && awards.overridden.includes(overrideKey);
  const godFooter = onChangeWinner && overrideKey ? (
    <div className="mt-2 pt-2 border-t flex items-center gap-2 text-[11px]" style={{ borderColor: 'var(--border)' }}>
      {isOverride && <span className="text-[var(--text-sec)]">Commissioner&apos;s pick</span>}
      <button
        onClick={() => onChangeWinner(overrideKey)}
        className="ml-auto font-semibold hover:underline"
        style={{ color: 'var(--accent)' }}
      >
        🛠️ Change winner
      </button>
    </div>
  ) : null;

  // Coach of the Year — no coach entities yet, so honor the best team's staff.
  if (def.coach) {
    const topTeam = [...(league?.teams ?? [])]
      .sort((a, b) => b.record.wins - a.record.wins)[0] as BasketballTeam | undefined;
    return (
      <Shell def={def}>
        {topTeam ? (
          <div className="flex items-center gap-2.5">
            <TeamLogo
              abbreviation={topTeam.abbreviation}
              primaryColor={topTeam.primaryColor}
              secondaryColor={topTeam.secondaryColor}
              size="md"
            />
            <div className="min-w-0">
              <div className="font-bold truncate">{topTeam.city} coaching staff</div>
              <div className="text-xs text-[var(--text-sec)]">
                {topTeam.city} {topTeam.name} · {topTeam.record.wins}–{topTeam.record.losses}
              </div>
            </div>
          </div>
        ) : (
          <NotAwarded def={def} />
        )}
      </Shell>
    );
  }

  if (!winner) {
    return <Shell def={def}><NotAwarded def={def} />{godFooter}</Shell>;
  }

  const player = playerById[winner.winnerId];
  if (!player) return <Shell def={def}><NotAwarded def={def} />{godFooter}</Shell>;
  const team = player.rosterSlot ? teamById.get(player.rosterSlot.teamId) : undefined;

  const statsMap = def.stats === 'finals' ? awards.finalsStats : awards.seasonStats;
  const pg = perGame(statsMap?.get(player.id) ?? emptyBasketballStats());

  const statline: { label: string; value: string }[] = def.defensive
    ? [
        { label: 'PPG', value: (pg.points ?? 0).toFixed(1) },
        { label: 'SPG', value: (pg.steals ?? 0).toFixed(1) },
        { label: 'BPG', value: (pg.blocks ?? 0).toFixed(1) },
      ]
    : [
        { label: 'PPG', value: (pg.points ?? 0).toFixed(1) },
        { label: 'RPG', value: (pg.totalRebounds ?? 0).toFixed(1) },
        { label: 'APG', value: (pg.assists ?? 0).toFixed(1) },
      ];

  return (
    <Shell def={def}>
      <div className="flex items-center gap-2.5">
        <button
          onClick={() => onPlayerClick(player.id)}
          className="flex items-center gap-2.5 min-w-0 text-left group"
        >
          <PlayerAvatar
            firstName={player.firstName}
            lastName={player.lastName}
            primaryColor={team?.primaryColor ?? '#999'}
            secondaryColor={team?.secondaryColor ?? '#fff'}
            photoUrl={avatarPhoto(player)}
            size="md"
          />
          <div className="min-w-0">
            <div className="font-bold truncate group-hover:underline leading-tight">
              {player.firstName} {player.lastName}
            </div>
            {team && (
              <div className="flex items-center gap-1.5 text-xs text-[var(--text-sec)]">
                <TeamLogo
                  abbreviation={team.abbreviation}
                  primaryColor={team.primaryColor}
                  secondaryColor={team.secondaryColor}
                  size="xs"
                />
                {team.city} · {player.sportData.position}
              </div>
            )}
          </div>
        </button>

        <div className="ml-auto flex gap-3 shrink-0">
          {statline.map(s => (
            <div key={s.label} className="text-right">
              <div className="text-base font-black tabular-nums leading-tight" style={{ color: 'var(--accent)' }}>
                {s.value}
              </div>
              <div className="text-[9px] uppercase tracking-widest opacity-60">{s.label}</div>
            </div>
          ))}
        </div>
      </div>

      {winner.finalists.length > 0 && (
        <div className="mt-2 pt-2 border-t text-[11px] text-[var(--text-sec)] truncate" style={{ borderColor: 'var(--border)' }}>
          <span className="opacity-60">Finalists: </span>
          {winner.finalists
            .map(id => playerById[id])
            .filter(Boolean)
            .map(p => `${p.firstName[0]}. ${p.lastName}`)
            .join(', ') || '—'}
        </div>
      )}
      {godFooter}
    </Shell>
  );
}

/**
 * God Mode: pick any player as an award's winner. Opens on the current winner
 * and finalists; typing a name searches every player in the league.
 */
function WinnerPicker({
  def, awards, current, isOverride, playerById, teamById, onClose, onPick,
}: {
  def: AwardDef;
  awards: SeasonAwards;
  current: AwardResult | null;
  isOverride: boolean;
  playerById: Record<string, BasketballPlayer>;
  teamById: Map<string, BasketballTeam>;
  onClose: () => void;
  onPick: (playerId: string | null) => Promise<void>;
}) {
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const q = query.trim().toLowerCase();
  const statsMap = def.stats === 'finals' ? awards.finalsStats : awards.seasonStats;
  const ppg = (id: string) => {
    const st = statsMap?.get(id as BasketballPlayer['id']);
    return st && st.gamesPlayed > 0 ? st.points / st.gamesPlayed : 0;
  };
  const matches = (q
    ? Object.values(playerById)
        .filter(p => `${p.firstName} ${p.lastName}`.toLowerCase().includes(q))
        .sort((a, b) => ppg(b.id) - ppg(a.id))
    : [current?.winnerId, ...(current?.finalists ?? [])]
        .map(id => (id ? playerById[id] : undefined))
        .filter((p): p is BasketballPlayer => !!p)
  ).slice(0, 12);

  async function pick(playerId: string | null) {
    setSaving(true);
    try { await onPick(playerId); } finally { setSaving(false); }
  }

  return (
    <Modal open onClose={onClose} title={`${def.emoji} ${def.label}: change winner`} maxWidthClass="max-w-md">
      <input
        type="search"
        value={query}
        onChange={e => setQuery(e.target.value)}
        placeholder="Search any player by name"
        aria-label="Search players"
        className="w-full rounded-lg border bg-[var(--surface-2)] text-[var(--text)] text-sm px-3 py-2"
        style={{ borderColor: 'var(--border)' }}
      />
      <div className="mt-3 rounded-lg border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
        {matches.length === 0 ? (
          <p className="px-3 py-3 text-sm text-[var(--text-sec)]">{q ? 'No player matches that name.' : 'Type a name to find a player.'}</p>
        ) : matches.map(p => {
          const team = p.rosterSlot ? teamById.get(p.rosterSlot.teamId) : undefined;
          const isCurrent = p.id === current?.winnerId;
          return (
            <button
              key={p.id}
              disabled={saving || isCurrent}
              onClick={() => void pick(p.id)}
              className="w-full flex items-center gap-2 px-3 py-2 border-t first:border-t-0 text-left text-sm hover:bg-[var(--surface-2)] disabled:opacity-60"
              style={{ borderColor: 'var(--border)' }}
            >
              <span className="w-7 text-xs font-mono text-[var(--text-sec)]">{p.sportData.position}</span>
              <span className="font-semibold truncate flex-1">{p.firstName} {p.lastName}</span>
              <span className="text-xs text-[var(--text-sec)] tabular-nums">{team?.abbreviation ?? 'FA'} · {ppg(p.id).toFixed(1)} PPG</span>
              {isCurrent && <span className="text-[10px] font-black" style={{ color: 'var(--accent)' }}>WINNER</span>}
            </button>
          );
        })}
      </div>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        {isOverride && <Button variant="secondary" disabled={saving} onClick={() => void pick(null)}>Back to voted winner</Button>}
        <Button variant="ghost" disabled={saving} onClick={onClose}>Cancel</Button>
      </div>
    </Modal>
  );
}

function AllLeagueSection({
  title, teams, teamById, onPlayerClick, userTeamId,
}: {
  title: string;
  teams: AllLeagueTeam[];
  teamById: Map<string, BasketballTeam>;
  onPlayerClick: (id: string) => void;
  userTeamId: string | null;
}) {
  if (teams.length === 0 || teams.every(t => t.players.length === 0)) return null;
  return (
    <section className="mt-8">
      <h2 className="text-lg font-bold mb-3">{title}</h2>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {teams.map(team => (
          <div key={team.name} className="rounded-xl border bg-[var(--surface)] overflow-hidden" style={{ borderColor: 'var(--border)' }}>
            <div className="px-3 py-2 border-b text-[10px] font-bold uppercase tracking-widest opacity-70" style={{ borderColor: 'var(--border)', background: 'var(--muted)' }}>
              {team.name}
            </div>
            <ul>
              {team.players.map(pl => {
                const t = pl.teamId ? teamById.get(pl.teamId) : null;
                const isUser = !!userTeamId && pl.teamId === userTeamId;
                return (
                  <li key={pl.playerId}>
                    <button
                      onClick={() => onPlayerClick(pl.playerId)}
                      className="w-full flex items-center gap-2 px-3 py-1.5 border-t first:border-t-0 text-left text-sm hover:bg-[var(--surface-2)]"
                      style={{ borderColor: 'var(--border)', background: isUser ? 'color-mix(in srgb, var(--accent) 10%, transparent)' : undefined }}
                    >
                      <span className="w-6 text-xs font-mono text-[var(--text-sec)]">{pl.position}</span>
                      <span className="font-semibold truncate flex-1">{pl.name}</span>
                      {isUser && <span className="text-[10px] font-black" style={{ color: 'var(--accent)' }}>YOU</span>}
                      {t && <TeamLogo abbreviation={t.abbreviation} primaryColor={t.primaryColor} secondaryColor={t.secondaryColor} size="xs" />}
                      <span className="text-[10px] text-[var(--text-sec)] tabular-nums">{pl.statline}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

function Shell({ def, children }: { def: AwardDef; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-[var(--surface)] p-3" style={{ borderColor: 'var(--border)' }}>
      <div className="flex items-center gap-2 mb-2">
        <span className="text-lg leading-none" aria-hidden>{def.emoji}</span>
        <h2 className="text-[11px] uppercase tracking-widest font-bold opacity-70">{def.label}</h2>
      </div>
      {children}
    </section>
  );
}

function NotAwarded({ def }: { def: AwardDef }) {
  return (
    <div className="text-sm text-[var(--text-sec)] py-2">
      {NOT_AWARDED_REASON[def.key] ?? 'Not awarded this season.'}
    </div>
  );
}

function Loading() {
  return (
    <main className="max-w-6xl mx-auto p-3 sm:p-5 md:p-8">
      <Skeleton className="h-8 w-40 mb-6" />
      <SkeletonList rows={6} />
    </main>
  );
}

function NotFound({ message }: { message: string }) {
  return (
    <main className="max-w-4xl mx-auto p-3 sm:p-5 md:p-8">
      <p className="mb-4">{message}</p>
      <Link href="/" className="text-sm font-semibold hover:underline" style={{ color: 'var(--accent)' }}>
        Start or load a league
      </Link>
    </main>
  );
}
