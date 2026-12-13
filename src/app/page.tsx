import { ModernAnimatedSignIn } from '@/components/ModernAnimatedSignIn';

export default function Home() {
  return (
    <main className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--text-2)]">
      <div className="w-full flex-1">
        <ModernAnimatedSignIn />
      </div>

      <footer className="relative z-10 w-full border-t border-[var(--border)] bg-[var(--surface)] px-4 py-4 text-center text-xs font-medium text-[var(--text-3)]">
        <p>CareerPilot © 2026 • Your search, your pace • Nothing is submitted from this workspace</p>
      </footer>
    </main>
  );
}
