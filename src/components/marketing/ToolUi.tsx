import Link from 'next/link';
import { TeamLogo } from '@/components/ui/TeamLogo';

/**
 * Small presentational pieces shared by the data pages on the marketing site
 * (playoff odds, mock draft pages), so they read as one product with the
 * trade machine: white cards on the page background, team colours as accents,
 * bars for percentages, solid calls to action.
 *
 * Server-safe: no hooks, no client code.
 */

export interface TeamLook {
  abbrev: string;
  colors: string[];
  logo?: string;
}

export const teamColor = (t: TeamLook | undefined) => t?.colors[0] ?? '#334155';

/** White or near-black, whichever reads better on a team colour. */
export function textOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.55 ? '#111827' : '#ffffff';
}

/** A team logo on a white disc, so it reads on any background. */
export function TeamBadge({ team, size = 'sm' }: { team: TeamLook | undefined; size?: 'sm' | 'md' | 'lg' }) {
  if (!team) return null;
  const box = size === 'lg' ? 'h-16 w-16' : size === 'md' ? 'h-10 w-10' : 'h-7 w-7';
  return (
    <span className={`inline-flex shrink-0 items-center justify-center rounded-full bg-white ${size === 'sm' ? '' : 'shadow-sm ring-1 ring-black/5'} ${box}`}>
      <TeamLogo
        abbreviation={team.abbrev}
        primaryColor={team.colors[0] ?? '#334155'}
        secondaryColor={team.colors[1] ?? '#ffffff'}
        logoUrl={team.logo || undefined}
        logoOnWhite
        size={size === 'lg' ? 'lg' : size === 'md' ? 'md' : 'sm'}
      />
    </span>
  );
}

/** A white card. `title` adds a header strip. */
export function Panel({
  title, aside, children, className = '',
}: {
  title?: React.ReactNode;
  aside?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm ${className}`}>
      {title && (
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-gray-200 px-4 py-3 sm:px-5">
          <h2 className="text-lg font-bold text-gray-900">{title}</h2>
          {aside && <div className="text-xs text-gray-500">{aside}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/** A thin bar for a 0 to 100 value. */
export function Bar({ value, tone = 'bg-blue-600', className = '' }: { value: number; tone?: string; className?: string }) {
  const width = Math.max(0, Math.min(100, value));
  return (
    <span className={`block h-1.5 overflow-hidden rounded-full bg-gray-100 ${className}`} aria-hidden="true">
      <span className={`block h-full rounded-full ${tone}`} style={{ width: `${width}%` }} />
    </span>
  );
}

/** Week-over-week change in percentage points: green up, red down, dash when flat. */
export function Delta({ value, suffix = '' }: { value: number | null; suffix?: string }) {
  if (value === null || Math.abs(value) < 0.5) return <span className="text-gray-300">—</span>;
  const up = value > 0;
  return (
    // No sr-only text here: inside a sideways-scrolling table an absolutely
    // positioned span escapes the scroller and widens the whole page on a phone.
    <span
      aria-label={`${up ? 'up' : 'down'} ${Math.abs(value).toFixed(1)}${suffix}`}
      className={`inline-flex items-center gap-0.5 font-semibold tabular-nums ${up ? 'text-emerald-700' : 'text-red-700'}`}
    >
      <span aria-hidden="true" className="text-[10px]">{up ? '▲' : '▼'}</span>
      <span aria-hidden="true">{Math.abs(value).toFixed(1)}{suffix}</span>
    </span>
  );
}

/** Small label pill: a position, a tier, a round. */
export function Tag({ children, tone = 'bg-slate-100 text-slate-700' }: { children: React.ReactNode; tone?: string }) {
  return <span className={`inline-flex items-center justify-center rounded px-1.5 py-0.5 text-[11px] font-bold ${tone}`}>{children}</span>;
}

/** The solid call to action that closes a page or points at another tool. */
export function SolidCta({
  title, body, href, label, tone = 'blue', prefetch,
}: {
  title: string;
  body: string;
  href: string;
  label: string;
  /** blue = the main ask on the page; light = a secondary pointer. */
  tone?: 'blue' | 'light';
  prefetch?: boolean;
}) {
  const blue = tone === 'blue';
  return (
    <div className={`flex flex-col items-start gap-4 rounded-xl px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6 ${blue ? 'bg-blue-600 text-white' : 'border border-gray-200 bg-white shadow-sm'}`}>
      <div>
        <h2 className={`text-lg font-bold ${blue ? '' : 'text-gray-900'}`}>{title}</h2>
        <p className={`mt-0.5 text-sm ${blue ? 'text-blue-50' : 'text-gray-600'}`}>{body}</p>
      </div>
      <Link
        href={href}
        prefetch={prefetch}
        className={`shrink-0 rounded-lg px-4 py-2.5 text-sm font-semibold shadow-sm ${blue ? 'bg-white text-blue-700 hover:bg-blue-50' : 'bg-blue-600 text-white hover:bg-blue-700'}`}
      >
        {label}
      </Link>
    </div>
  );
}

/** Breadcrumb used at the top of the data pages. */
export function Crumbs({ items }: { items: Array<{ label: string; href?: string }> }) {
  return (
    <nav className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-gray-500" aria-label="Breadcrumb">
      {items.map((c, i) => (
        <span key={`${c.label}-${i}`} className="flex items-center gap-2">
          {i > 0 && <span className="text-gray-300" aria-hidden="true">/</span>}
          {c.href ? <Link href={c.href} className="hover:text-gray-800">{c.label}</Link> : <span className="text-gray-800">{c.label}</span>}
        </span>
      ))}
    </nav>
  );
}

/** Prose block classes for the explanatory text under a tool. */
export const NOTES_PROSE = `prose prose-gray max-w-none prose-headings:text-gray-900 prose-headings:font-bold
  prose-h2:text-xl prose-h2:mt-0 prose-h3:text-base prose-h3:mt-5 prose-h3:mb-1
  prose-p:text-gray-700 prose-li:text-gray-700 prose-strong:text-gray-900
  prose-a:text-blue-600 prose-a:font-medium prose-a:no-underline hover:prose-a:underline`;

/** A draft prospect's tier as a tinted pill. */
export function TierPill({ tier }: { tier: string }) {
  const tone =
    tier === 'Blue-chip' ? 'bg-blue-600 text-white'
      : tier === '1st-round' ? 'bg-blue-100 text-blue-800'
        : tier === 'Day 2' ? 'bg-slate-200 text-slate-800'
          : 'bg-slate-100 text-slate-600';
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${tone}`}>{tier}</span>;
}
