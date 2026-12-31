import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { SITE } from '@/lib/content/rosters2026';
import { Breadcrumbs, ContentFrame, JsonLd, breadcrumbJsonLd } from '@/components/content/ContentBits';
import { getTradeMachineData } from '@/lib/tradeMachine/server';
import { money, type TMTeam } from '@/lib/tradeMachine/types';
import { TradeMachine } from '../TradeMachine';
import { SHARE_IMAGE } from '@/lib/content/shareImage';

export const dynamicParams = false;

interface Props { params: Promise<{ team: string }> }

export function generateStaticParams() {
  return getTradeMachineData().teams.map(t => ({ team: t.slug }));
}

function teamFor(slug: string): TMTeam | undefined {
  return getTradeMachineData().teams.find(t => t.slug === slug);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { team } = await params;
  const t = teamFor(team);
  if (!t) return {};
  const data = getTradeMachineData();
  const full = `${t.city} ${t.name}`;
  const top = [...t.players].sort((a, b) => b.value - a.value).slice(0, 2).map(p => p.name).join(' and ');
  const title = `${full} Trade Machine ${data.seasonLabel} — Trade Assets & Cap`;
  const description = `Build a ${full} trade with real ${data.seasonLabel} contracts and picks. ${t.name} trade assets led by ${top}, a ${money(t.payroll)} payroll (${t.capTier.toLowerCase()}), salary matching and AI verdicts.`;
  const url = `${SITE}/trade-machine/${t.slug}`;
  return { title: { absolute: `${title} | BS Hoops` }, description, alternates: { canonical: url }, openGraph: { title, description, url, images: [SHARE_IMAGE] } };
}

export default async function TeamTradeMachinePage({ params }: Props) {
  const { team } = await params;
  const t = teamFor(team);
  if (!t) notFound();
  const data = getTradeMachineData();
  const full = `${t.city} ${t.name}`;
  const url = `${SITE}/trade-machine/${t.slug}`;
  const byValue = [...t.players].sort((a, b) => b.value - a.value);
  const assets = byValue.slice(0, 6);
  const expiring = t.players.filter(p => p.yearsLeft <= 1 && p.salary > 0).sort((a, b) => b.salary - a.salary).slice(0, 6);
  const expiringTotal = t.players.filter(p => p.yearsLeft <= 1).reduce((s, p) => s + p.salary, 0);
  // Default partner: the first team in a different cap position (any other team works).
  const partner = data.teams.find(o => o.abbrev !== t.abbrev && o.capTier !== t.capTier) ?? data.teams.find(o => o.abbrev !== t.abbrev)!;
  const room = data.cap - t.payroll;

  return (
    <ContentFrame wide>
      <JsonLd data={breadcrumbJsonLd([
        { label: 'Home', url: `${SITE}/` },
        { label: 'Trade Machine', url: `${SITE}/trade-machine` },
        { label: full, url },
      ])} />
      <Breadcrumbs items={[{ label: 'Home', href: '/' }, { label: 'Trade Machine', href: '/trade-machine' }, { label: full }]} />

      <header className="mb-6 max-w-3xl">
        <h1 className="text-4xl sm:text-5xl font-black tracking-tight mb-3" style={{ fontFamily: 'var(--font-display)' }}>
          {full} Trade Machine
        </h1>
        <p className="text-[var(--text-sec)] text-lg leading-relaxed">
          Build a {t.name} trade with real {data.seasonLabel} contracts and draft picks.{t.record ? ` The ${t.name} are ${t.record} this season` : ` The ${t.name}`} with a {money(t.payroll)} payroll, {room > 0 ? `${money(room)} under the cap` : t.capTier.toLowerCase()}, which sets how much salary they can take back in a deal.
        </p>
      </header>

      <div className="grid gap-4 md:grid-cols-3 mb-8">
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm">
          <h2 className="font-black mb-2">Top trade assets</h2>
          <ol className="space-y-1.5 text-sm">
            {assets.map(p => (
              <li key={p.id} className="flex justify-between gap-2"><span className="font-semibold truncate">{p.name}</span><span className="text-[var(--text-sec)] shrink-0">{p.pos} · {p.age} · {p.ovr} OVR</span></li>
            ))}
          </ol>
        </div>
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm">
          <h2 className="font-black mb-2">Expiring contracts</h2>
          {expiring.length ? (
            <ol className="space-y-1.5 text-sm">
              {expiring.map(p => (
                <li key={p.id} className="flex justify-between gap-2"><span className="font-semibold truncate">{p.name}</span><span className="text-[var(--text-sec)] shrink-0">{money(p.salary)}</span></li>
              ))}
            </ol>
          ) : <p className="text-sm text-[var(--text-sec)]">No expiring deals.</p>}
          {expiringTotal > 0 && <p className="mt-2 text-xs text-[var(--text-sec)]">{money(expiringTotal)} expiring in all — useful salary for matching.</p>}
        </div>
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm">
          <h2 className="font-black mb-2">Draft picks they own</h2>
          {t.picks.length ? (
            <ul className="flex flex-wrap gap-1.5 text-xs">
              {t.picks.map(k => <li key={k.id} className="rounded-md border border-[var(--border)] px-2 py-1 font-semibold">{k.label}</li>)}
            </ul>
          ) : <p className="text-sm text-[var(--text-sec)]">No tradable picks in the next few drafts.</p>}
          <p className="mt-2 text-xs text-[var(--text-sec)]">Cap status: {t.capTier}.</p>
        </div>
      </div>

      <TradeMachine data={data} initialA={t.abbrev} initialB={partner.abbrev} />

      <section className="mt-10 flex flex-wrap gap-2">
        <Link href={`/rosters/2026/${t.slug}`} className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm font-semibold hover:border-[var(--accent)]">{full} roster & payroll</Link>
        <Link href={`/predictions/${t.slug}`} className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm font-semibold hover:border-[var(--accent)]">{t.name} playoff odds</Link>
        <Link href={`/mock-draft/2027/${t.slug}`} className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm font-semibold hover:border-[var(--accent)]">{t.name} 2027 mock draft</Link>
        <Link href="/trade-machine" className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm font-semibold hover:border-[var(--accent)]">All teams</Link>
      </section>
    </ContentFrame>
  );
}
