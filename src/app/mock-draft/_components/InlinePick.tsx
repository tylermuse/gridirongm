'use client';

import { createContext, useContext, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { trackEvent } from '@bs/core/analytics/track';
import { boardDeltaLabel, type InlinePickOption } from '@/lib/mockDraft/engine';
import { textOn } from '@/components/marketing/ToolUi';
import { GradePill } from './GradePill';

/**
 * Pick-on-the-page for /mock-draft/2027/[team].
 *
 * The page server-renders every "Draft →" link (and the hero chips) as plain
 * links into the mock tool, which is what search engines and no-JS visitors
 * get. Each carries `data-inline-pick=<pid>` and `data-inline-slot=<slot>`.
 * Once hydrated, InlinePickRoot catches those clicks and shows the result card
 * in the matching InlinePickSlot instead. Every number on the card was computed
 * on the server (InlinePickOption), so a pick costs no network call.
 */

export interface InlinePickConfig {
  team: { name: string; abbrev: string; slug: string; color: string };
  pickNo: number;
  /** What our house mock takes at this pick. */
  aiPick: Pick<InlinePickOption, 'pid' | 'name' | 'pos' | 'college' | 'rank'> | null;
  /** Every prospect a link on the page can pick, by pid. */
  options: Record<number, InlinePickOption>;
  /** The team's picks across all 7 rounds, for the "Keep drafting" label. */
  teamPickCount: number;
  runGmHref: string;
}

interface Selection {
  pid: number;
  slot: string;
  /** Bumped per pick so picking the same player again still re-scrolls. */
  n: number;
}

const Ctx = createContext<{ config: InlinePickConfig; selection: Selection | null } | null>(null);

function keepDraftingHref(config: InlinePickConfig, pid: number): string {
  return `/mock-draft?team=${config.team.slug}&go=1&pick=${pid}&r=7`;
}

function keepDraftingLabel(config: InlinePickConfig): string {
  const n = config.teamPickCount;
  if (n >= 3) return `Keep drafting: picks 2–${n} for the ${config.team.name} →`;
  if (n === 2) return `Keep drafting: pick 2 for the ${config.team.name} →`;
  return 'Run the rest of the mock →';
}

export function InlinePickRoot({ config, children }: { config: InlinePickConfig; children: ReactNode }) {
  const [selection, setSelection] = useState<Selection | null>(null);

  function onClickCapture(e: MouseEvent<HTMLDivElement>) {
    // New-tab and other modified clicks keep the link's normal behaviour.
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = (e.target as HTMLElement).closest<HTMLElement>('[data-inline-pick]');
    if (!link) return;
    const pid = Number(link.dataset.inlinePick);
    const slot = link.dataset.inlineSlot;
    const option = config.options[pid];
    if (!option || !slot) return;
    e.preventDefault();
    e.stopPropagation();
    setSelection((prev) => ({ pid, slot, n: (prev?.n ?? 0) + 1 }));
    trackEvent('mock_inline_pick', {
      team: config.team.slug,
      pickNo: config.pickNo,
      prospectId: pid,
      grade: option.grade,
      surface: slot === 'hero' ? 'hero' : 'table',
    });
  }

  return (
    <Ctx.Provider value={{ config, selection }}>
      <div onClickCapture={onClickCapture}>{children}</div>
    </Ctx.Provider>
  );
}

/** Where the result card appears for picks made from links tagged `data-inline-slot={id}`. Empty until then. */
export function InlinePickSlot({ id }: { id: string }) {
  const ctx = useContext(Ctx);
  const ref = useRef<HTMLDivElement>(null);
  const selection = ctx?.selection?.slot === id ? ctx.selection : null;

  useEffect(() => {
    if (selection) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [selection]);

  if (!ctx || !selection) return null;
  const option = ctx.config.options[selection.pid];
  if (!option) return null;
  return (
    <div ref={ref} className="mt-4 scroll-mb-24">
      <ResultCard config={ctx.config} option={option} />
    </div>
  );
}

function ResultCard({ config, option }: { config: InlinePickConfig; option: InlinePickOption }) {
  const { team, aiPick } = config;
  const sameAsAi = aiPick?.pid === option.pid;
  return (
    <div role="status" aria-live="polite" className="overflow-hidden rounded-xl border border-gray-200 bg-white text-left shadow-sm">
      <div
        className="flex items-center justify-between gap-3 px-4 py-2.5 sm:px-5"
        style={{ backgroundColor: team.color, color: textOn(team.color) }}
      >
        <span className="text-xs font-semibold uppercase tracking-wider">Your pick · No. {config.pickNo}</span>
        <span className="text-xs font-semibold opacity-80">{team.abbrev}</span>
      </div>
      <div className="px-4 py-4 sm:px-5">
        <div className="flex items-start gap-4">
          <div className="min-w-0 flex-1">
            <p className="text-lg leading-snug text-gray-900">
              You took <strong>{option.name}</strong> ({option.pos}, {option.college}) at No. {config.pickNo}.
            </p>
            <p className={`mt-1 text-sm ${option.needFit ? 'font-semibold text-emerald-700' : 'text-gray-500'}`}>
              {option.needFit ?? 'Not a need position'}
            </p>
            {aiPick && (
              <p className="mt-2 text-sm text-gray-600">
                {sameAsAi ? (
                  <>Same pick as our AI. Great minds.</>
                ) : (
                  <>
                    Our AI took <strong className="text-gray-900">{aiPick.name}</strong> ({aiPick.pos}, board #{aiPick.rank}).{' '}
                    <span className="tabular-nums">{boardDeltaLabel(option.rank, aiPick.rank)}</span>
                    <span className="text-gray-400"> · you: board #{option.rank}</span>
                  </>
                )}
              </p>
            )}
          </div>
          <div className="shrink-0 text-center">
            <GradePill grade={option.grade} size="lg" />
            <div className="mt-1 text-[10px] uppercase tracking-wide text-gray-500">Grade</div>
          </div>
        </div>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <Link
            href={keepDraftingHref(config, option.pid)}
            prefetch={false}
            onClick={() => trackEvent('mock_inline_cta', { team: team.slug, action: 'keep_drafting' })}
            className="inline-flex items-center justify-center rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-500"
          >
            {keepDraftingLabel(config)}
          </Link>
          <Link
            href={config.runGmHref}
            prefetch={false}
            onClick={() => trackEvent('mock_inline_cta', { team: team.slug, action: 'run_gm' })}
            className="inline-flex items-center justify-center rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-800 transition-colors hover:bg-gray-50"
          >
            Run the {team.name} as GM →
          </Link>
        </div>
      </div>
    </div>
  );
}
