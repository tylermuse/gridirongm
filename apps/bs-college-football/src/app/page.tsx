import { ProgramPicker } from '@/components/home/ProgramPicker';
import { APP_DESCRIPTION, APP_TAGLINE } from '@/lib/config';

export default function HomePage() {
  return (
    <main className="mx-auto max-w-5xl px-4 pb-28 pt-8">
      <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">{APP_TAGLINE}</h1>
      <p className="mt-2 max-w-2xl text-[var(--text-sec)]">{APP_DESCRIPTION}</p>
      <p className="mb-6 mt-1 text-sm text-[var(--text-sec)]">Pick your program to begin.</p>
      <ProgramPicker />
    </main>
  );
}
