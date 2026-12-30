'use client';

import { Badge, GameRow, ProgramLink } from '@/components/league/parts';
import { formatFor } from '@/lib/league/postseason';
import { useLeague } from '@/lib/store/leagueStore';

const cardCls = 'rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5';
const label = 'text-xs font-bold uppercase tracking-wider text-[var(--text-sec)]';
const lum = (hex: string) => (0.299 * parseInt(hex.slice(1, 3), 16) + 0.587 * parseInt(hex.slice(3, 5), 16) + 0.114 * parseInt(hex.slice(5, 7), 16)) / 255;

/** A game nobody has reached yet. */
const tbd = (key: string) => (
  <div key={key} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5">
    {[0, 1].map(i => (
      <div key={i} className={`flex items-center gap-2 py-1.5 ${i ? 'border-t border-[var(--border)]' : ''}`}>
        <span className="ml-7 h-5 w-5 rounded border border-dashed border-[var(--border)]" />
        <span className="text-xs italic text-[var(--text-sec)]">TBD</span>
      </div>
    ))}
  </div>
);

/** The postseason, laid out as BS Football's playoffs: the champion's banner, the bracket round by round, then the title games and bowls. */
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
  const rounds = format.roundNames.length;
  // The first round is the teams without a bye; every round after it halves down to the title game.
  const gamesIn = (round: number) => (round === 1 ? (format.field - format.byes) / 2 : 2 ** (rounds - round));

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-black font-display tracking-tight leading-tight">Season {league.meta.season} Playoff</h1>
        <p className="mt-0.5 text-sm text-[var(--text-sec)]">
          {format.field} teams this season. The champions of the ACC, Big Ten, Big 12 and SEC are in, with the highest-ranked
          {format.groupOfSixBid === 'champion' ? ' champion' : ' team'} from the other conferences. The rest are the best-ranked teams left.
          Seeds 1 to {format.byes} skip the first round.
        </p>
      </div>

      {champion && (
        <section className="rounded-2xl px-8 py-10 text-center"
          style={{ background: `linear-gradient(135deg, ${champion.primaryColor}, ${champion.secondaryColor})`, color: lum(champion.primaryColor) > 0.6 ? '#111827' : '#ffffff' }}>
          <div className="mb-2 text-5xl" aria-hidden="true">🏆</div>
          <div className="mb-1 text-3xl font-black"><ProgramLink program={champion} /> {champion.nickname}</div>
          <div className="text-base font-semibold opacity-80">{league.meta.season} National Champions</div>
        </section>
      )}

      {!ps && (
        <p className={`${cardCls} text-sm text-[var(--text-sec)]`}>
          The postseason starts after week 14, with the conference championships. The field is set once they are played.
        </p>
      )}

      {ps && (
        <section className={cardCls}>
          <h2 className={`mb-3 ${label}`}>Bracket</h2>
          <div className="flex gap-2 overflow-x-auto pb-2 lg:grid lg:overflow-visible" style={{ gridTemplateColumns: `repeat(${rounds}, minmax(0, 1fr))` }}>
            {format.roundNames.map((name, i) => {
              const games = post.filter(g => g.kind === 'playoff' && g.round === i + 1);
              const open = Math.max(0, gamesIn(i + 1) - games.length);
              return (
                <div key={name} className="flex min-w-[200px] shrink-0 flex-col justify-center lg:min-w-0 lg:shrink">
                  <div className="mb-1.5 text-center text-[10px] font-medium uppercase tracking-wide text-[var(--text-sec)]">{name}</div>
                  <div className="space-y-2">
                    {games.map(g => <GameRow key={g.id} index={index} game={g} seeds={ps.seeds} />)}
                    {Array.from({ length: open }, (_, k) => tbd(`${name}${k}`))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {ps && (
        <section className={cardCls}>
          <h2 className={`mb-3 ${label}`}>The field</h2>
          <ol className="grid grid-cols-1 gap-x-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {ps.seeds.map((id, i) => {
              const p = index.programs.get(id)!;
              return (
                <li key={id} className={`flex items-center gap-2 rounded-lg px-2 py-1.5 ${id === index.user.id ? 'bg-blue-500/10 ring-1 ring-blue-500/30' : ''}`}>
                  <span className="w-5 text-right text-[10px] text-[var(--text-sec)]">{i + 1}</span>
                  <Badge program={p} size={20} /><ProgramLink program={p} className="min-w-0 flex-1 truncate text-xs font-semibold" />
                  {i < format.byes && <span className="text-[9px] font-bold uppercase text-green-600">Bye</span>}
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {titles.length > 0 && (
        <section className={cardCls}>
          <h2 className={`mb-3 ${label}`}>Conference championships</h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {titles.map(g => (
              <div key={g.id}><p className="mb-1 text-[10px] font-medium uppercase tracking-wide text-[var(--text-sec)]">{g.label}</p><GameRow index={index} game={g} /></div>
            ))}
          </div>
        </section>
      )}

      {bowls.length > 0 && (
        <section className={cardCls}>
          <h2 className={`mb-3 ${label}`}>Bowl games <span className="font-normal normal-case tracking-normal">{bowls.length}</span></h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">{bowls.map(g => <GameRow key={g.id} index={index} game={g} />)}</div>
        </section>
      )}
    </div>
  );
}
