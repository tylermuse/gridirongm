/** A draft grade as a tinted pill: A green, B blue, C amber, D and F red. */
export function GradePill({ grade, size = 'sm' }: { grade: string; size?: 'sm' | 'lg' }) {
  if (!grade) return null;
  const letter = grade[0];
  const tone =
    letter === 'A' ? 'bg-emerald-100 text-emerald-800'
      : letter === 'B' ? 'bg-blue-100 text-blue-800'
        : letter === 'C' ? 'bg-amber-100 text-amber-900'
          : 'bg-red-100 text-red-800';
  const box = size === 'lg' ? 'h-12 min-w-12 px-2 text-xl font-black' : 'h-5 min-w-7 px-1.5 text-[11px] font-bold';
  return <span className={`inline-flex shrink-0 items-center justify-center rounded-full tabular-nums ${box} ${tone}`}>{grade}</span>;
}
