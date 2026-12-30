'use client';

import { Badge, GameRow, ProgramLink, border, card } from '@/components/league/parts';
import { formatFor } from '@/lib/league/postseason';
import { useLeague } from '@/lib/store/leagueStore';

/** The postseason: conference championships, the bracket round by round, and the bowl games. */
export default function PlayoffPage() {
  const index = useLeague();
  if (!index) return null;
  const { league } = index;
  const format = formatFor(league.meta);
  const ps = league.meta.postseason;
  const post = index.games.filter(g => g.kind);
  const titles = post.filter(g => g.kind === 'title');
  const bowls = post.filter(g => g.kind === 'bowl');
  const champion = ps?.championId ? index.programs.get(ps.championId) : undefined;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Playoff</h1>
        <p className="mt-1 text-sm text-[var(--text-sec)]">
          {format.field} teams this season. The champions of the ACC, Big Ten, Big 12 and SEC are in, with the highest-ranked
          {format.groupOfSixBid === 'champion' ? ' champion' : ' team'} from the other conferences. The rest are the best-ranked teams left.
          Seeds 1 to {format.byes} skip the first round.
        </p>
      </div>

      {champion && (
        <section className={`${card} flex items-center gap-4 p-5`} style={border}>
          <Badge program={champion} size={56} />
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-[var(--text-sec)]">National champions</p>
            <p className="text-2xl font-extrabold"><ProgramLink program={champion} /></p>
          </div>
        </section>
      )}

      {!ps && (
        <p className={`${card} px-4 py-4 text-sm text-[var(--text-sec)]`} style={border}>
          The postseason starts after week 14, with the conference championships. The field is set once they are played.
        </p>
      )}

      {ps && (
        <section>
          <h2 className="mb-2 text-sm font-bold">The field</h2>
          <ol className={`${card} grid grid-cols-1 gap-x-4 p-2 text-sm sm:grid-cols-2 lg:grid-cols-3`} style={border}>
            {ps.seeds.map((id, i) => {
              const p = index.programs.get(id)!;
              return (
                <li key={id} className="flex items-center gap-2 px-2 py-1.5" style={{ background: id === index.user.id ? 'var(--accent-glow)' : undefined }}>
                  <span className="w-5 text-right text-xs font-bold tabular-nums">{i + 1}</span>
                  <Badge program={p} size={22} /><ProgramLink program={p} className="min-w-0 flex-1 truncate font-semibold" />
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {format.roundNames.map((name, i) => {
        const games = post.filter(g => g.kind === 'playoff' && g.round === i + 1);
        if (!games.length) return null;
        return (
          <section key={name}>
            <h2 className="mb-2 text-sm font-bold">{name}</h2>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">{games.map(g => <GameRow key={g.id} index={index} game={g} />)}</div>
          </section>
        );
      })}

      {titles.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-bold">Conference championships</h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {titles.map(g => (
              <div key={g.id}><p className="mb-1 text-xs text-[var(--text-sec)]">{g.label}</p><GameRow index={index} game={g} /></div>
            ))}
          </div>
        </section>
      )}

      {bowls.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-bold">Bowl games <span className="font-normal text-[var(--text-sec)]">{bowls.length}</span></h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">{bowls.map(g => <GameRow key={g.id} index={index} game={g} />)}</div>
        </section>
      )}
    </div>
  );
}
