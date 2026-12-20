import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { AuthModal } from './AuthModal';
import { ThemeToggle } from './ThemeToggle';

export type PublicNavTab = 'home' | 'rapid' | 'track' | 'my-reports' | 'none';

const NAV_ITEMS: Array<{ key: Exclude<PublicNavTab, 'none'>; label: string; to: string }> = [
  { key: 'home', label: 'Home', to: '/' },
  { key: 'rapid', label: 'Rapid Report', to: '/report/rapid' },
  { key: 'track', label: 'Track Report', to: '/track' },
  { key: 'my-reports', label: 'My Reports', to: '/my-reports' },
];

export function ReporterHeader({
  activeTab = 'none',
  showCoordinatorLink = true,
}: {
  activeTab?: PublicNavTab;
  showCoordinatorLink?: boolean;
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const { configured: authConfigured, user, signOut } = useAuth();

  return (
    <header className="bg-surface border-b border-border sticky top-0 z-30">
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-primary-text font-headline text-title-md tracking-tight rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span
            className="material-symbols-outlined text-[22px] text-primary"
            aria-hidden="true"
          >
            radio_button_checked
          </span>
          <span className="font-bold">RECORD</span>
        </Link>

        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-1"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.key;
            return (
              <Link
                key={item.key}
                to={item.to}
                aria-current={active ? 'page' : undefined}
                className={`px-3 py-1.5 rounded-full text-label-lg whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  active
                    ? 'bg-light-blue text-primary'
                    : 'text-secondary-text hover:text-primary-text hover:bg-surface-subtle'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          {authConfigured && (
            user ? (
              <div className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-border bg-surface-subtle text-label-md text-primary-text">
                <span className="material-symbols-outlined text-[16px] text-primary" aria-hidden="true">
                  account_circle
                </span>
                <span className="max-w-[140px] truncate" title={user.email ?? 'Signed in'}>
                  {user.email ?? 'Account'}
                </span>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="ml-1 text-secondary-text hover:text-primary-text underline text-label-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
                >
                  Sign Out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-border text-label-md text-secondary-text hover:text-primary-text hover:bg-surface-subtle whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  login
                </span>
                <span>Sign In</span>
              </button>
            )
          )}
          {showCoordinatorLink && (
            <Link
              to="/coordinator"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-border text-label-md text-secondary-text hover:text-primary-text hover:bg-surface-subtle transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                shield_person
              </span>
              <span>Coordinator</span>
            </Link>
          )}
          <ThemeToggle compact />
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-expanded={mobileMenuOpen}
            aria-label="Toggle navigation menu"
            className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-md border border-border text-secondary-text hover:text-primary-text hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              {mobileMenuOpen ? 'close' : 'menu'}
            </span>
          </button>
        </div>
      </div>

      {mobileMenuOpen && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden border-t border-border bg-surface px-4 py-3 flex flex-col gap-1"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.key;
            return (
              <Link
                key={item.key}
                to={item.to}
                onClick={() => setMobileMenuOpen(false)}
                aria-current={active ? 'page' : undefined}
                className={`px-3 py-2 rounded-md text-label-lg ${
                  active
                    ? 'bg-light-blue text-primary'
                    : 'text-secondary-text hover:text-primary-text hover:bg-surface-subtle'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
          {showCoordinatorLink && (
            <Link
              to="/coordinator"
              onClick={() => setMobileMenuOpen(false)}
              className="px-3 py-2 rounded-md text-label-lg text-secondary-text hover:text-primary-text hover:bg-surface-subtle inline-flex items-center gap-2"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                shield_person
              </span>
              <span>Coordinator Workspace</span>
            </Link>
          )}
          {authConfigured && (
            user ? (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  void signOut();
                }}
                className="px-3 py-2 rounded-md text-label-lg text-left text-secondary-text hover:text-primary-text hover:bg-surface-subtle inline-flex items-center gap-2"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  logout
                </span>
                <span>Sign Out ({user.email ?? 'Account'})</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setAuthModalOpen(true);
                }}
                className="px-3 py-2 rounded-md text-label-lg text-left text-secondary-text hover:text-primary-text hover:bg-surface-subtle inline-flex items-center gap-2"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  login
                </span>
                <span>Sign In</span>
              </button>
            )
          )}
        </nav>
      )}
      <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />
    </header>
  );
}
