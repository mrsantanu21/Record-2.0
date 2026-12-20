export function App() {
  return (
    <main className="min-h-screen bg-background text-on-background flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-surface border border-border rounded-lg p-6 shadow-sm">
        <div className="flex items-center gap-2 text-primary font-label text-label-md mb-2">
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            verified_user
          </span>
          <span>RECORD 2.0</span>
        </div>
        <h1 className="font-headline text-headline-md text-primary-text mb-2">
          Foundation Ready
        </h1>
        <p className="text-body-md text-secondary-text">
          Phase 3 scaffolding is initialized with React, TypeScript, Vite, Tailwind CSS, and
          Public Sans design tokens.
        </p>
      </div>
    </main>
  );
}

export default App;
